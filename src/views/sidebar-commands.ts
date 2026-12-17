import * as vscode from 'vscode';
import { MainPanel } from '../panels/MainPanel';
import type { GitService } from '../git/git-service';
import type { BranchInfo, RemoteInfo, StashEntry, TagInfo, WorktreeInfo } from '../git/types';
import { splitUpstreamRef } from '../git/upstream-ref';
import { stashLabel, tagRef } from '../git/ref-names';
import { resolveDefaultWorktreePath } from '../utils/worktree-path';
import { openRemoteInBrowser } from '../utils/open-remote';
import { openStashInMultiDiff } from '../utils/stash-multi-diff';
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

function getWorktreeUri(wtItem: WorktreeArg): vscode.Uri | undefined {
  const wtPath = wtItem?.worktree?.path;
  return wtPath ? vscode.Uri.file(wtPath) : undefined;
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

/**
 * The commands behind the sidebar views' toolbar and item menus (and the
 * command palette). Most open a modal in the graph panel; the rest run git
 * directly and refresh the sidebar and the graph.
 */
export function registerSidebarCommands(deps: SidebarCommandDeps): vscode.Disposable[] {
  const git = deps.gitService;

  /** Run a git operation started from the sidebar: refresh the sidebar and
   *  the graph after it, show `success` if given, and report a failure. A
   *  failure that left conflicts (a stash apply) opens the conflict UI. */
  function runSidebarOp(op: () => Promise<unknown>, success?: string): Promise<void> {
    return op().then(() => {
      deps.refreshSidebar();
      runInBackground(MainPanel.currentPanel?.postRefresh(), 'graph refresh');
      if (success) void vscode.window.showInformationMessage(success);
    }, async (err: unknown) => {
      showOpError(err);
      // A failed check only leaves the error above as the whole report.
      const conflicts = await git().getConflictFiles().catch(() => []);
      if (conflicts.length > 0) MainPanel.showConflictsWithPanel(deps.extensionUri);
    });
  }

  return [
    vscode.commands.registerCommand('gitGraphPlus.refresh', () => {
      deps.refreshSidebar();
      runInBackground(MainPanel.currentPanel?.postRefresh(), 'graph refresh');
    }),
    vscode.commands.registerCommand('gitGraphPlus.fetch', () => {
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'fetch' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.pull', () => {
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'pull' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.push', () => {
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'push' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.publishBranch', () => {
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'push' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.checkoutBranch', (item: BranchArg) => {
      const ref = item?.branch?.name;
      if (ref) {
        return runSidebarOp(() => git().checkout(ref));
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.checkoutTag', (item: TagArg) => {
      // A tag checks out as a detached HEAD. The full ref keeps a same-named
      // branch from winning the lookup.
      const name = item?.tag?.name;
      if (name) {
        return runSidebarOp(() => git().checkout(tagRef(name)));
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.checkoutRemoteBranch', (branchItem: BranchArg) => {
      if (branchItem?.branch) {
        const ref = branchItem.branch.name; // e.g. origin/main
        const localName = remoteBranchParts(branchItem.branch).branch;
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'checkoutRemote', remoteName: ref, localName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteRemoteBranch', (branchItem: BranchArg) => {
      const branch = branchItem?.branch;
      if (branch?.name) {
        const { remote, branch: name } = remoteBranchParts(branch);
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'deleteRemoteBranch', remote, name });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.mergeBranch', (item: { branch?: BranchInfo; tag?: TagInfo } | undefined) => {
      // A local or remote branch, or a tag, merged into the current branch.
      const branchName = item?.branch?.name ?? item?.tag?.name;
      if (branchName) {
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'mergeBranch', branchName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashApply', (stashItem: StashArg) => {
      // Item-only command: without a stash item, do nothing rather than fall
      // back to stash@{0} and apply a stash the user never picked.
      const index = stashItem?.stash?.index;
      if (typeof index !== 'number') return;
      return runSidebarOp(() => git().stashApply(index));
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashPop', (stashItem: StashArg) => {
      const stash = stashItem?.stash;
      if (typeof stash?.index !== 'number') return;
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'stashPop', index: stash.index, message: stashLabel(stash) });
    }),
    vscode.commands.registerCommand('gitGraphPlus.createBranch', () => {
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'createBranch' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashSave', () => {
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'stashSave' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.createTag', () => {
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'createTag' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.pushTag', (tagItem: TagArg) => {
      // Through the graph's modal, which lets the user pick the remote.
      const tagName = tagItem?.tag?.name;
      if (tagName) {
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'pushTag', tagName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.showTagDetails', (tagItem: TagArg) => {
      const tagName = tagItem?.tag?.name;
      if (tagName) {
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'tagDetails', tagName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.setUpstream', (branchItem: BranchArg) => {
      const branch = branchItem?.branch;
      if (branch?.name) {
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'setUpstream', branchName: branch.name, upstream: branch.upstream });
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
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'pushAllTags' });
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteRemoteTag', (tagItem: TagArg) => {
      const tagName = tagItem?.tag?.name;
      if (tagName) {
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'deleteRemoteTag', tagName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteBranch', (branchItem: BranchArg) => {
      const branchName = branchItem?.branch?.name;
      if (branchName) {
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'deleteBranch', branchName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.renameBranch', (branchItem: BranchArg) => {
      const oldName = branchItem?.branch?.name;
      if (oldName) {
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'renameBranch', branchName: oldName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteTag', (tagItem: TagArg) => {
      const tagName = tagItem?.tag?.name;
      if (tagName) {
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'deleteTag', tagName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashDrop', (stashItem: StashArg) => {
      const stash = stashItem?.stash;
      if (typeof stash?.index !== 'number') return;
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'stashDrop', index: stash.index, message: stashLabel(stash) });
    }),
    vscode.commands.registerCommand('gitGraphPlus.stashBranch', (stashItem: StashArg) => {
      const stash = stashItem?.stash;
      if (typeof stash?.index !== 'number') return;
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'stashBranch', index: stash.index, message: stashLabel(stash) });
    }),
    vscode.commands.registerCommand('gitGraphPlus.addWorktree', async (branchItem: BranchArg) => {
      // From a branch's menu the new worktree starts on that branch.
      const startPoint = branchItem?.branch?.name;
      const defaultPath = await resolveDefaultWorktreePath(git(), deps.repoPath());
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'addWorktree', defaultPath, ...(startPoint ? { startPoint } : {}) });
    }),
    vscode.commands.registerCommand('gitGraphPlus.manageRemotes', () => {
      MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'manageRemotes' });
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
    vscode.commands.registerCommand('gitGraphPlus.removeRemote', async (remoteItem: RemoteArg) => {
      const name = remoteItem?.remote?.name;
      if (!name) return;
      const removeLabel = t('removeRemoteButton');
      const choice = await vscode.window.showWarningMessage(
        t('confirmRemoveRemote', name),
        { modal: true },
        removeLabel,
      );
      if (choice !== removeLabel) return;
      await runSidebarOp(() => git().removeRemote(name), t('remoteRemoved', name));
    }),
    vscode.commands.registerCommand('gitGraphPlus.pruneWorktrees', () => {
      return runSidebarOp(() => git().worktreePrune(), t('worktreesPruned'));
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
        await openStashInMultiDiff(git(), { ...stash, hash: stash.hash });
      } catch (err) {
        showOpError(err);
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.checkoutRemoteBranchExplicit', (branch: BranchInfo | undefined) => {
      if (branch) {
        const localName = remoteBranchParts(branch).branch;
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'checkoutRemote', remoteName: branch.name, localName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.deleteRemoteBranchExplicit', (branch: BranchInfo | undefined) => {
      if (branch) {
        const { remote, branch: branchName } = remoteBranchParts(branch);
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'deleteRemoteBranch', remote, name: branchName });
      }
    }),
    vscode.commands.registerCommand('gitGraphPlus.openWorktree', (wtItem: WorktreeArg) => {
      const uri = getWorktreeUri(wtItem);
      if (uri) void vscode.commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: true });
    }),
    vscode.commands.registerCommand('gitGraphPlus.openWorktreeInFileExplorer', (wtItem: WorktreeArg) => {
      // VS Code's own Explorer action: shows the folder in Finder / Explorer /
      // the Linux file manager the same way on every platform.
      const uri = getWorktreeUri(wtItem);
      if (uri) void vscode.commands.executeCommand('revealFileInOS', uri);
    }),
    vscode.commands.registerCommand('gitGraphPlus.removeWorktree', (wtItem: WorktreeArg) => {
      if (wtItem?.worktree) {
        const wtPath = wtItem.worktree.path;
        const wtBranch = wtItem.worktree.branch;
        MainPanel.showModalWithPanel(deps.extensionUri, { modal: 'removeWorktree', path: wtPath, branch: wtBranch });
      }
    }),
  ];
}
