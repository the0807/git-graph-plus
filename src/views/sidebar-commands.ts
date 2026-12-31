import * as vscode from 'vscode';
import { MainPanel } from '../panels/MainPanel';
import type { GitService } from '../git/git-service';
import type { BranchInfo, RemoteInfo, StashEntry, TagInfo, WorktreeInfo } from '../git/types';
import { splitUpstreamRef } from '../git/upstream-ref';
import type { ShowModalPayload } from '../utils/message-bus';
import { headRef, REMOTES_PREFIX, stashLabel, tagRef } from '../git/ref-names';
import { resolveDefaultWorktreePath } from '../utils/worktree-path';
import { openPullRequestPage, openRemoteInBrowser } from '../utils/open-remote';
import { hostActions } from '../host/host-actions';
import { errorMessageOf } from '../utils/error-message';
import { t } from '../utils/l10n';
import { runInBackground } from '../utils/background';

// What a sidebar command receives: the clicked tree item, or undefined when it
// runs from the command palette. Only the field each command reads is typed.
type BranchArg = { branch?: BranchInfo } | undefined;
type TagArg = { tag?: TagInfo } | undefined;
type StashArg = { stash?: StashEntry } | undefined;
type RemoteArg = { remote?: RemoteInfo } | undefined;
type WorktreeArg = { worktree?: WorktreeInfo } | undefined;

/** `origin/feat/x` → remote `origin`, branch `feat/x`. Uses the remote the
 *  branch list resolved (remote names may contain '/'), else the first segment. */
function remoteBranchParts(branch: { name: string; remote?: string }): { remote: string; branch: string } {
  return splitUpstreamRef(branch.name, branch.remote ? [branch.remote] : []);
}

/** Copy a name, confirming it like the graph's Copy items do. */
async function copyToClipboard(text: string): Promise<void> {
  await vscode.env.clipboard.writeText(text);
  void vscode.window.showInformationMessage(t('copiedToClipboard'));
}

/** Report a failed sidebar operation the way the panel does. */
function showOpError(err: unknown): void {
  void vscode.window.showErrorMessage(errorMessageOf(err));
}

/** What the sidebar commands need from the extension around them. */
export interface SidebarCommandDeps {
  extensionUri: vscode.Uri;
  /** The active repo's GitService (it changes when the repo switches). */
  gitService(): GitService;
  repoPath(): string;
  /** Refresh the sidebar views (debounced). */
  refreshSidebar(): void;
}

/** The full ref of a local or remote branch: a tag can have the same name. */
function branchRef(branch: BranchInfo): string {
  return branch.remote ? REMOTES_PREFIX + branch.name : headRef(branch.name);
}

/**
 * The commands behind the sidebar views' toolbar and item menus (and the
 * command palette). Most open a modal in the graph panel; the rest run git
 * directly and refresh the sidebar and the graph.
 */
export function registerSidebarCommands(deps: SidebarCommandDeps): vscode.Disposable[] {
  const git = deps.gitService;

  /** The repository a command was started on. The sidebar can move to another
   *  while the command waits (for git, for an answer of the user), so what
   *  comes after a wait goes to this one. */
  const startedOn = () => ({ git: deps.gitService(), repoPath: deps.repoPath() });

  /** A modal in the graph of the repo the sidebar shows. */
  const showModal = (payload: ShowModalPayload, repoPath = deps.repoPath()) => MainPanel.showModalWithPanel(deps.extensionUri, repoPath, payload);

  /** Run a git operation started from the sidebar: refresh the sidebar and
   *  the graph after it, show `success` if given, and report a failure. A
   *  failure that left conflicts (a stash apply) opens the conflict UI. */
  function runSidebarOp(op: (git: GitService) => Promise<unknown>, success?: string, { git, repoPath } = startedOn()): Promise<void> {
    return op(git).then(() => {
      deps.refreshSidebar();
      runInBackground(MainPanel.refreshShowing(repoPath), 'graph refresh');
      if (success) void vscode.window.showInformationMessage(success);
    }, async (err: unknown) => {
      showOpError(err);
      // A failed check only leaves the error above as the whole report.
      const conflicts = await git.getConflictFiles().catch(() => []);
      if (conflicts.length === 0) return;
      // It changed the working tree on the way to the conflict.
      runInBackground(MainPanel.refreshShowing(repoPath), 'graph refresh');
      MainPanel.showConflictsWithPanel(deps.extensionUri, repoPath);
    });
  }

  return [
    vscode.commands.registerCommand('gitGraphPlus.refresh', () => {
      deps.refreshSidebar();
      runInBackground(MainPanel.refreshShowing(deps.repoPath()), 'graph refresh');
    }),
    vscode.commands.registerCommand('gitGraphPlus.fetch', () => {
      showModal({ modal: 'fetch' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.pull', () => {
      showModal({ modal: 'pull' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.push', () => {
      showModal({ modal: 'push' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.pushBranch', (branchItem: BranchArg) => {
      const branch = branchItem?.branch?.name;
      if (branch) showModal({ modal: 'push', branch });
    }),
    vscode.commands.registerCommand('gitGraphPlus.publishBranch', () => {
      showModal({ modal: 'push' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.checkoutBranch', (item: BranchArg) => {
      const ref = item?.branch?.name;
      if (ref) {
        return runSidebarOp(git => git.checkout(ref));
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.checkoutTag', (item: TagArg) => {
      // A tag checks out as a detached HEAD. The full ref keeps a same-named
      // branch from winning the lookup.
      const name = item?.tag?.name;
      if (name) {
        return runSidebarOp(git => git.checkout(tagRef(name)));
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.checkoutRemoteBranch', (branchItem: BranchArg) => {
      if (branchItem?.branch) {
        const ref = branchItem.branch.name; // e.g. origin/main
        const localName = remoteBranchParts(branchItem.branch).branch;
        showModal({ modal: 'checkoutRemote', remoteName: ref, localName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteRemoteBranch', (branchItem: BranchArg) => {
      const branch = branchItem?.branch;
      if (branch?.name) {
        const { remote, branch: name } = remoteBranchParts(branch);
        showModal({ modal: 'deleteRemoteBranch', remote, name });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.mergeBranch', (item: { branch?: BranchInfo; tag?: TagInfo } | undefined) => {
      // A local or remote branch, or a tag, merged into the current branch.
      const { branch, tag } = item ?? {};
      if (branch?.name) {
        showModal({ modal: 'mergeBranch', ref: branchRef(branch) });
      } else if (tag?.name) {
        showModal({ modal: 'mergeBranch', ref: tagRef(tag.name) });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.rebaseBranch', (item: BranchArg) => {
      // The current branch, onto the one of the menu.
      if (item?.branch?.name) showModal({ modal: 'rebaseBranch', ref: branchRef(item.branch) });
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashApply', (stashItem: StashArg) => {
      // Item-only command: without a stash item, do nothing rather than fall
      // back to stash@{0} and apply a stash the user never picked.
      const hash = stashItem?.stash?.hash;
      if (!hash) return;
      return runSidebarOp(git => git.stashApply(hash));
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashPop', (stashItem: StashArg) => {
      const stash = stashItem?.stash;
      if (!stash?.hash) return;
      showModal({ modal: 'stashPop', hash: stash.hash, index: stash.index, message: stashLabel(stash) });
    }),
    vscode.commands.registerCommand('gitGraphPlus.createBranch', () => {
      showModal({ modal: 'createBranch' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.cleanUpBranches', () => {
      showModal({ modal: 'cleanUpBranches' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashSave', () => {
      showModal({ modal: 'stashSave' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.createTag', () => {
      showModal({ modal: 'createTag' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.pushTag', (tagItem: TagArg) => {
      // Through the graph's modal, which lets the user pick the remote.
      const tagName = tagItem?.tag?.name;
      if (tagName) {
        showModal({ modal: 'pushTag', tagName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.showTagDetails', (tagItem: TagArg) => {
      const tagName = tagItem?.tag?.name;
      if (tagName) {
        showModal({ modal: 'tagDetails', tagName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.setUpstream', (branchItem: BranchArg) => {
      const branch = branchItem?.branch;
      if (branch?.name) {
        showModal({ modal: 'setUpstream', branchName: branch.name, upstream: branch.upstreamIsLocal ? undefined : branch.upstream });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.copyBranchName', async (branchItem: BranchArg) => {
      // A remote branch's name includes its remote (origin/feat), as in the graph.
      const name = branchItem?.branch?.name;
      if (name) await copyToClipboard(name);
    }),
    vscode.commands.registerCommand('gitGraphPlus.copyTagName', async (tagItem: TagArg) => {
      const tagName = tagItem?.tag?.name;
      if (tagName) await copyToClipboard(tagName);
    }),
    vscode.commands.registerCommand('gitGraphPlus.pushAllTags', () => {
      // Through the graph's modal, which lets the user pick the remote.
      showModal({ modal: 'pushAllTags' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteRemoteTag', (tagItem: TagArg) => {
      const tagName = tagItem?.tag?.name;
      if (tagName) {
        showModal({ modal: 'deleteRemoteTag', tagName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteBranch', (branchItem: BranchArg) => {
      const branchName = branchItem?.branch?.name;
      if (branchName) {
        showModal({ modal: 'deleteBranch', branchName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.renameBranch', (branchItem: BranchArg) => {
      const oldName = branchItem?.branch?.name;
      if (oldName) {
        showModal({ modal: 'renameBranch', branchName: oldName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteTag', (tagItem: TagArg) => {
      const tagName = tagItem?.tag?.name;
      if (tagName) {
        showModal({ modal: 'deleteTag', tagName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashDrop', (stashItem: StashArg) => {
      const stash = stashItem?.stash;
      if (!stash?.hash) return;
      showModal({ modal: 'stashDrop', hash: stash.hash, index: stash.index, message: stashLabel(stash) });
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashBranch', (stashItem: StashArg) => {
      const stash = stashItem?.stash;
      if (!stash?.hash) return;
      showModal({ modal: 'stashBranch', hash: stash.hash, index: stash.index, message: stashLabel(stash) });
    }),
    vscode.commands.registerCommand('gitGraphPlus.addWorktree', async (branchItem: BranchArg) => {
      // From a branch's menu the new worktree starts on that branch.
      const startPoint = branchItem?.branch?.name;
      const { git, repoPath } = startedOn();
      const defaultPath = await resolveDefaultWorktreePath(git, repoPath);
      showModal({ modal: 'addWorktree', defaultPath, ...(startPoint ? { startPoint } : {}) }, repoPath);
    }),
    vscode.commands.registerCommand('gitGraphPlus.manageRemotes', () => {
      showModal({ modal: 'manageRemotes' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.openRemoteInBrowser', async (remoteItem: RemoteArg) => {
      const name = remoteItem?.remote?.name;
      if (!name) return;
      try {
        await openRemoteInBrowser(git(), name);
      } catch (err) {
        showOpError(err);
      }
    }),
    // One command under the name its host gives it (GitLab's is a merge request).
    ...['gitGraphPlus.createPullRequest', 'gitGraphPlus.createMergeRequest'].map(id => vscode.commands.registerCommand(id, async (branchItem: BranchArg) => {
      const branch = branchItem?.branch;
      if (!branch?.name) return;
      const { branch: name, remote } = branch.remote ? remoteBranchParts(branch) : { branch: branch.name, remote: undefined };
      try {
        await openPullRequestPage(git(), name, remote);
      } catch (err) {
        showOpError(err);
      }
    })),
    vscode.commands.registerCommand('gitGraphPlus.removeRemote', async (remoteItem: RemoteArg) => {
      const name = remoteItem?.remote?.name;
      if (!name) return;
      const repo = startedOn();
      const removeLabel = t('removeRemoteButton');
      const choice = await vscode.window.showWarningMessage(
        t('confirmRemoveRemote', name),
        { modal: true },
        removeLabel,
      );
      if (choice !== removeLabel) return;
      await runSidebarOp(git => git.removeRemote(name), t('remoteRemoved', name), repo);
    }),
    vscode.commands.registerCommand('gitGraphPlus.pruneWorktrees', () => {
      return runSidebarOp(git => git.worktreePrune(), t('worktreesPruned'));
    }),
    // Sidebar branch/remote branch/tag click: show its commit in the graph.
    // Tree data carries abbreviated hashes; resolve the full one so a commit
    // already in the loaded log is selected in place rather than pinned.
    vscode.commands.registerCommand('gitGraphPlus.showRefInGraph', async (arg?: { hash?: string }) => {
      const short = arg?.hash;
      if (!short) return;
      const repoPath = deps.repoPath();
      const found = await git().searchByHash(short).catch(() => null);
      MainPanel.revealInGraph(deps.extensionUri, repoPath, found?.hash ?? short);
    }),
    // Sidebar stash click: open the stash in the graph with its changes shown.
    // Apply/Pop/Drop stay on the item's right-click menu.
    vscode.commands.registerCommand('gitGraphPlus.showStashInGraph', (stashItem: StashArg) => {
      const hash = stashItem?.stash?.hash;
      if (hash) {
        MainPanel.revealInGraph(deps.extensionUri, deps.repoPath(), hash);
      }
    }),
    // Open a stash's changes in VS Code's multi-diff editor (#128).
    vscode.commands.registerCommand('gitGraphPlus.openStashInMultiDiff', async (stashItem: StashArg) => {
      const stash = stashItem?.stash;
      if (!stash?.hash) return;
      try {
        await hostActions().openStashDiff(git(), { ...stash, hash: stash.hash });
      } catch (err) {
        showOpError(err);
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.openWorktree', (wtItem: WorktreeArg) => {
      const path = wtItem?.worktree?.path;
      if (path) return hostActions().openWorktree(path).catch(showOpError);
    }),
    // On a worktree, or on the branch one has.
    vscode.commands.registerCommand('gitGraphPlus.pullWorktree', (item: WorktreeArg & BranchArg) => {
      const branch = item?.worktree?.branch ?? item?.branch?.name;
      if (branch !== undefined) showModal({ modal: 'pull', branch });
    }),
    vscode.commands.registerCommand('gitGraphPlus.openWorktreeInFileExplorer', (wtItem: WorktreeArg) => {
      const path = wtItem?.worktree?.path;
      if (path) return hostActions().revealInFileManager(path).catch(showOpError);
    }),
    vscode.commands.registerCommand('gitGraphPlus.removeWorktree', (wtItem: WorktreeArg) => {
      if (wtItem?.worktree) {
        const wtPath = wtItem.worktree.path;
        const wtBranch = wtItem.worktree.branch;
        showModal({ modal: 'removeWorktree', path: wtPath, branch: wtBranch });
      }
    }),
  ];
}
