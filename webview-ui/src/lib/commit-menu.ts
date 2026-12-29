import { fullRefOf } from '../../../src/git/ref-names';
import type { MenuAction } from '../components/common/ContextMenu.svelte';
import type { Commit } from './types';
import { t } from './i18n/index.svelte';
import { amendPrefillMessage } from './autosquash';
import { branchStore } from './stores/branches.svelte';
import { modalStore } from './stores/modals.svelte';
import { pipelineStore } from './stores/pipelines.svelte';
import { uiStore } from './stores/ui.svelte';
import { getVsCodeApi } from './vscode-api';
import { openAmendFor } from './amend-flow';

/** The graph modals a commit's menu opens. */
export type CommitMenuModal =
  | { kind: 'rebase'; onto: string }
  | { kind: 'reset'; hash: string }
  | { kind: 'cherryPick'; commits: string[] }
  | { kind: 'revert'; hash: string }
  | { kind: 'autosquash'; hash: string; subject: string; message: string; mode: 'fixup' | 'squash' | 'amend' };

/** What the commit menu needs from the graph around it. */
export interface CommitMenuContext {
  /** The checked-out branch's name. */
  currentBranch: string;
  /** Whether the commit is already in the current branch (HEAD included). */
  isOnCurrentBranch: boolean;
  /** The branches to offer a push up to the commit for: they have it, but not pushed yet. */
  pushableBranches: string[];
  /** The commit picked as bisect's bad end, waiting for a good one. */
  bisectBadCommit: string | null;
  /** This merge's fold state; undefined when the commit is no foldable merge. */
  fold: 'collapsed' | 'expanded' | undefined;
  mergeFoldState: { anyExpanded: boolean; anyCollapsed: boolean };
  openModal(modal: CommitMenuModal): void;
  /** `null` = from the root commit (#129). */
  openInteractiveRebase(base: string | null): void;
  /** Check out the commit itself (detached HEAD), asking about local changes first. */
  checkoutDetached(hash: string): void;
  startBisect(bad: string, good: string): void;
  /** Pick (or with null, drop) the bad end of a bisect to start. */
  setBisectBad(hash: string | null): void;
  setMergeCollapsed(hash: string, collapsed: boolean): void;
}

/** "Compare with Working Tree": show `hash` against the working tree, leaving any
 *  selection or comparison that was showing. */
function compareToWorkingItem(hash: string): MenuAction {
  return {
    label: t('graph.compareToWorking'),
    action: () => {
      uiStore.exitMultiSelect();
      uiStore.comparing = true;
      uiStore.compareRef1 = hash;
      uiStore.showBottomPanel = true;
      getVsCodeApi().postMessage({ type: 'compareToWorking', payload: { hash } });
    },
  };
}

/** Entries much like each other as one with a submenu; a single one stays as it is. */
function asSubmenu(label: string, items: MenuAction[]): MenuAction[] {
  return items.length > 1 ? [{ label, action: () => {}, children: items }] : items;
}

/**
 * The commit part of a graph row's context menu, as groups the caller joins
 * with separators: create, commit operations (checkout, cherry-pick, revert:
 * the most used, so near the top), branch operations, push/reset,
 * amend/fixup, compare/bisect, merge folding, pipelines, then export/copy.
 */
export function buildCommitMenuGroups(commit: Commit, ctx: CommitMenuContext): MenuAction[][] {
  const { currentBranch, isOnCurrentBranch } = ctx;
  const vscode = getVsCodeApi();
  const isStashCommit = commit.refs.some(r => r.type === 'stash');

  // Groups are collected separately, then joined with separators at the end.
  // Each non-empty group gets a separator before it (after the refs block).
  const groups: MenuAction[][] = [];

  if (!isStashCommit) {
    // ── Create ──
    const createGroup: MenuAction[] = [
      { label: t('graph.createBranchHere'), action: () => { modalStore.openCreateBranch(commit.hash); } },
      { label: t('graph.newTag'),           action: () => { modalStore.openCreateTag(commit.hash); } },
    ];
    // A branch here is handed over (the modal may open it as it is); a bare
    // commit becomes the start point of a new branch.
    const worktreeStartRef = commit.refs.find(r => r.type === 'head' || r.type === 'branch');
    createGroup.push({
      label: t('graph.createWorktree'),
      action: () => vscode.postMessage({ type: 'worktreeAddModalRequest', payload: { startPoint: worktreeStartRef?.name ?? commit.hash } }),
    });
    groups.push(createGroup);

    // ── Commit operations ──
    // Revert is offered only for ancestors of HEAD: a commit on another
    // branch (or a reflog-only one, #64) has changes that are not in the
    // current branch, so there is nothing to revert.
    groups.push([
      {
        label: t('graph.checkoutCommit'),
        action: () => ctx.checkoutDetached(commit.hash),
      },
      ...(isOnCurrentBranch ? [] : [
        { label: t('graph.cherryPickCommit'), action: () => { ctx.openModal({ kind: 'cherryPick', commits: [commit.hash] }); } },
      ]),
      ...(!isOnCurrentBranch ? [] : [
        { label: t('graph.revertCommit'),     action: () => { ctx.openModal({ kind: 'revert', hash: commit.hash }); } },
      ]),
    ]);

    // ── Branch / tag operations (merge, rebase, interactive rebase) ──
    const branchOps: MenuAction[] = [];
    const hasBranchOrTag = commit.refs.some(r => r.type === 'head' || r.type === 'branch' || r.type === 'remote-branch' || r.type === 'tag');
    if (hasBranchOrTag && !isOnCurrentBranch) {
      const localRef  = commit.refs.find(r => r.type === 'head' || r.type === 'branch');
      const remoteRef = commit.refs.find(r => r.type === 'remote-branch');
      const tagRef    = commit.refs.find(r => r.type === 'tag');
      const mergeRef  = localRef ?? remoteRef ?? tagRef;
      if (mergeRef && localRef?.name !== currentBranch) {
        branchOps.push({ label: t('graph.mergeInto', { branch: currentBranch }), action: () => { modalStore.openMerge(fullRefOf(mergeRef), branchStore.currentBranchLabel); } });
      }
    }
    if (!isOnCurrentBranch) {
      branchOps.push({ label: t('graph.rebaseTo', { branch: currentBranch }), action: () => { ctx.openModal({ kind: 'rebase', onto: commit.hash }); } });
    }
    // A reflog-only commit (#64) is no ancestor of HEAD, so an interactive
    // rebase onto it would move the branch rather than edit its history.
    // HEAD itself has no commits above it to edit.
    const isHeadCommit = commit.refs.some(r => r.type === 'head');
    if (!commit.unreachable && !isHeadCommit) {
      branchOps.push({ label: t('graph.interactiveRebaseTo', { branch: currentBranch }), action: () => { ctx.openInteractiveRebase(commit.hash); } });
    }
    // "To Here" excludes the commit itself, so a root commit could never be
    // edited. On a root of the current branch, also offer `rebase -i --root`
    // (#129), which puts the root in the todo list.
    if (commit.parents.length === 0 && isOnCurrentBranch) {
      branchOps.push({ label: t('graph.interactiveRebaseFromRoot', { branch: currentBranch }), action: () => { ctx.openInteractiveRebase(null); } });
    }
    if (branchOps.length > 0) groups.push(branchOps);

    // ── Push up to here / Reset ──
    const isHead = isHeadCommit;
    const pushResetGroup: MenuAction[] = [];
    // Push up to here: any commit a branch hasn't pushed. On the branch's tip
    // that is the whole branch, so it opens the plain Push (upstream/tags
    // options included); below it pushes only up to the commit. The modal
    // preselects the upstream's remote, as the toolbar Push does.
    const pushRemote = branchStore.defaultRemote;
    if (pushRemote && ctx.pushableBranches.length > 0) {
      const push = (branch: string) => {
        const isTip = commit.refs.some(r => (r.type === 'head' || r.type === 'branch') && r.name === branch);
        modalStore.openPush(
          pushRemote,
          isTip ? null : { hash: commit.hash, abbreviatedHash: commit.abbreviatedHash, subject: commit.subject },
          branch === branchStore.currentBranch?.name ? '' : branch,
        );
      };
      const [only, ...more] = ctx.pushableBranches;
      pushResetGroup.push(more.length === 0
        ? { label: t('graph.pushUpToHere', { branch: only }), action: () => { push(only); } }
        : {
          label: t('graph.pushUpToHerePick'),
          action: () => {},
          children: ctx.pushableBranches.map(branch => ({ label: branch, icon: 'git-branch', action: () => { push(branch); } })),
        });
    }
    if (!isHead) {
      pushResetGroup.push({ label: t('graph.resetBranchToHere', { branch: currentBranch }), action: () => { ctx.openModal({ kind: 'reset', hash: commit.hash }); } });
    }
    if (pushResetGroup.length > 0) groups.push(pushResetGroup);

    // ── Modify commit with staged changes (amend / fixup) ──
    // Amend rewrites HEAD; fixup records a `fixup!` commit against any commit.
    // Both fold the currently-staged changes into an existing commit, so they
    // live together. Amend only applies to HEAD.
    const modifyOps: MenuAction[] = [];
    if (isHead) {
      modifyOps.push({ label: t('graph.amendCommit'), action: () => { openAmendFor(commit); } });
    }
    // Open the SCM view so the user can stage changes before committing the
    // marker; the modal tracks the staged count live.
    const openAutosquash = (mode: 'fixup' | 'squash' | 'amend') => {
      ctx.openModal({ kind: 'autosquash', hash: commit.hash, subject: commit.subject, message: amendPrefillMessage(commit.subject, commit.body), mode });
      vscode.postMessage({ type: 'openScmView', payload: { returnFocus: true } });
    };
    // fixup!/squash! markers are committed on top of HEAD and only fold into
    // their target via `rebase --autosquash`, which can only reach commits in
    // the current branch's history. A marker against a commit on an unrelated
    // branch could never be autosquashed, so only offer it for ancestors of HEAD.
    if (isOnCurrentBranch) {
      modifyOps.push(...asSubmenu(t('graph.commitAutosquash'), [
        { label: t('graph.commitFixup'),  action: () => openAutosquash('fixup') },
        { label: t('graph.commitSquash'), action: () => openAutosquash('squash') },
        { label: t('graph.commitAmendFixup'), action: () => openAutosquash('amend') },
      ]));
    }
    if (modifyOps.length > 0) groups.push(modifyOps);

    // ── Compare / Multi-select ──
    const compareGroup: MenuAction[] = [compareToWorkingItem(commit.hash)];
    // Multi-select is driven by Shift/Cmd-click in the graph; while armed, the
    // single-commit menu still offers adding this commit or clearing the set.
    if (uiStore.multiSelectArmed) {
      compareGroup.push({
        label: t('graph.addToSelection'),
        action: () => { uiStore.toggleHash(commit.hash); },
      });
      compareGroup.push({
        label: t('graph.cancelSelection'),
        action: () => { uiStore.exitMultiSelect(); },
      });
    }
    // ── Bisect ── (shares the compare/inspect group)
    // A reflog-only commit (#64) is outside the history bisect walks, so it
    // can be neither endpoint; only cancelling a pending selection is offered.
    const bisectBad = ctx.bisectBadCommit;
    if (bisectBad) {
      if (!commit.unreachable) {
        compareGroup.push({ label: t('bisect.startGood'), action: () => ctx.startBisect(bisectBad, commit.hash) });
      }
      compareGroup.push({ label: t('bisect.cancelSelect'), action: () => ctx.setBisectBad(null) });
    } else if (!commit.unreachable) {
      compareGroup.push({ label: t('bisect.selectBad'), action: () => { ctx.setBisectBad(commit.hash); uiStore.selectedCommitHash = null; uiStore.showBottomPanel = false; } });
    }
    groups.push(compareGroup);
  } else {
    // ── Stash: compare to working ──
    groups.push([compareToWorkingItem(commit.hash)]);
  }

  // ── Merge folding (#95) ── this merge, then all merges. A pinned
  // slice (Show in Graph) has no folds, and these would replace it with the
  // normal log, so offer them only without one.
  if (!uiStore.slice) {
    const foldGroup: MenuAction[] = [];
    const fold = ctx.fold;
    if (fold) {
      foldGroup.push({
        label: fold === 'collapsed' ? t('graph.expandMerge') : t('graph.collapseMerge'),
        action: () => ctx.setMergeCollapsed(commit.hash, fold !== 'collapsed'),
      });
    }
    const { anyExpanded, anyCollapsed } = ctx.mergeFoldState;
    if (anyExpanded) {
      foldGroup.push({ label: t('graph.collapseAllMerges'), action: () => vscode.postMessage({ type: 'setAllMergesCollapsed', payload: { collapsed: true } }) });
    }
    if (anyCollapsed) {
      foldGroup.push({ label: t('graph.expandAllMerges'), action: () => vscode.postMessage({ type: 'setAllMergesCollapsed', payload: { collapsed: false } }) });
    }
    if (foldGroup.length > 0) groups.push(asSubmenu(t('graph.foldMerges'), foldGroup));
  }

  // ── Pipelines ── what the row's icon opens, also when the icons are off.
  const run = pipelineStore.runBehind(commit.hash);
  if (run) {
    groups.push(asSubmenu(t('pipelines.menu'), [
      { label: t('pipelines.view'), action: () => pipelineStore.open(commit.hash) },
      { label: t('pipelines.viewInBrowser'), action: () => vscode.postMessage({ type: 'openExternalUrl', payload: { url: run.url } }) },
    ]));
  }

  // ── Export / Copy ──
  // Read-only ways to get this commit's content out: copy identifiers to the
  // clipboard, or export the diff as a `.patch` file. Save Patch is offered
  // for real commits only (not stashes).
  const copyGroup: MenuAction[] = [];
  if (!isStashCommit) {
    copyGroup.push({ label: t('graph.savePatch'), action: () => vscode.postMessage({ type: 'saveCommitPatch', payload: { hash: commit.hash } }) });
  }
  copyGroup.push(...asSubmenu(t('graph.copy'), [
    { label: t('graph.copySHA'), action: () => vscode.postMessage({ type: 'copyToClipboard', payload: { text: commit.hash } }) },
    { label: t('graph.copyShortSHA'), action: () => vscode.postMessage({ type: 'copyToClipboard', payload: { text: commit.abbreviatedHash } }) },
    { label: t('graph.copyCommitInfo'), action: () => vscode.postMessage({ type: 'copyToClipboard', payload: { text: `${commit.abbreviatedHash} - ${commit.subject}` } }) },
  ]));
  groups.push(copyGroup);
  return groups;
}
