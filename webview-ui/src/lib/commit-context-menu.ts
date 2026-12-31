import type { MenuItem } from '../components/common/ContextMenu.svelte';
import { checkoutBranch, checkoutDetached, checkoutRemoteBranch, checkoutTag } from './checkout-flow';
import { buildCommitMenuGroups, type CommitMenuContext } from './commit-menu';
import { commitFlowMenu } from './flow-menu';
import { setMergeCollapsed } from './graph-fold';
import { buildMultiSelectMenu } from './graph-menus';
import { t } from './i18n/index.svelte';
import { dispatchInteractiveRebase } from './interactive-rebase';
import { joinMenuGroups, MENU_SEPARATOR, sortRefsForMenu } from './menu';
import { buildRefMenuItems } from './ref-menu';
import { branchStore } from './stores/branches.svelte';
import { commitStore } from './stores/commits.svelte';
import { defaultsStore } from './stores/defaults.svelte';
import { modalStore } from './stores/modals.svelte';
import { uiStore } from './stores/ui.svelte';
import type { Commit } from './types';
import type { BisectPick } from './utils/bisect-pick.svelte';
import { branchesToPush, commitsOnRemotes, type BranchSets } from './utils/branch-sets';
import { resolveDrop } from './utils/dragDrop';
import { shortHash } from './utils/hash-abbrev.svelte';
import { getVsCodeApi } from './vscode-api';

/** Route an interactive-rebase request to the GUI modal or the classic
 *  terminal flow, per the gitGraphPlus.interactiveRebase.mode setting. */
export function openInteractiveRebase(base: string | null): void {
  dispatchInteractiveRebase(base, uiStore.interactiveRebaseMode, {
    // GUI mode keeps the multi-selection armed while the modal is open (the
    // modal clears it on close, like squash/cherry-pick). Classic mode hands
    // off to the terminal with no modal, so clear the selection now.
    openModal: (b) => { modalStore.openInteractiveRebase(b); },
    runClassic: (b) => {
      getVsCodeApi().postMessage({ type: 'runClassicRebase', payload: { base: b } });
      uiStore.exitMultiSelect();
    },
  });
}

// Entry for "Interactive Rebase selected commits". `chain` is oldest→newest
// (getSquashChain); base = parent of the oldest selected commit.
function startSelectionRebase(chain: Commit[], candidates: string[], dropOutline: () => void): void {
  const base = chain[0].parents[0];
  const current = branchStore.currentBranch?.name;
  if (candidates.length === 1 && candidates[0] === current) {
    // No branch switch needed: open the editor directly. It warns about
    // uncommitted changes itself and offers autostash (#131).
    openInteractiveRebase(base);
    dropOutline();
  } else {
    modalStore.openRebaseTarget(candidates, base);
  }
}

interface CommitContext extends Pick<CommitMenuContext, 'fold' | 'mergeFoldState'> {
  branchSets: BranchSets;
  /** The multi-selection. */
  selectedSet: ReadonlySet<string>;
  bisect: BisectPick;
  /** Remove the outline of the right-clicked row. */
  dropOutline(): void;
}

/** Whether pushing the current branch up to `hash` would send something: it is
 *  not on the upstream or, for a branch without one, not on any remote. */
function isUnpushed(hash: string, { currentBranchCommits, currentBranchLocalOnly }: BranchSets): boolean {
  const current = branchStore.currentBranch;
  if (!current || (current.upstream && !current.upstreamGone)) return currentBranchLocalOnly.has(hash);
  return currentBranchCommits.has(hash) && !commitsOnRemotes(commitStore.commits, commitStore.rows).has(hash);
}

/** The branches a push up to `hash` is offered for: the current one when it has
 *  the commit, else the others that do. */
function pushableBranches(hash: string, currentBranch: string, sets: BranchSets): string[] {
  if (sets.currentBranchCommits.has(hash) && branchStore.currentBranch) return isUnpushed(hash, sets) ? [currentBranch] : [];
  return branchesToPush(hash, commitStore.commits, branchStore.localBranches, commitStore.rows);
}

/** The context menu of a commit's row, or of the selection it belongs to. */
export function commitContextMenu(commit: Commit, ctx: CommitContext): MenuItem[] {
  // With a detached HEAD (also mid-rebase / bisect) there is no branch name,
  // so menu labels fall back to the short HEAD SHA.
  const head = branchStore.head;
  const currentBranch = head.detached
    ? (shortHash(head.hash) || 'HEAD')
    : (branchStore.currentBranch?.name ?? 'HEAD');

  // ── Dedicated multi-select menu ──
  // When 2+ commits are selected and the right-clicked commit is part of the
  // selection, show only actions that operate on the whole selection — not the
  // single-commit menu (whose entries would silently target just this commit).
  if (uiStore.multiSelectArmed
    && uiStore.selectedCommitHashes.length >= 2
    && ctx.selectedSet.has(commit.hash)) {
    return buildMultiSelectMenu({
      displayCommits: commitStore.commits,
      currentBranchCommits: ctx.branchSets.currentBranchCommits,
      openSquash: chain => {
        const hasPushedCommits = !!branchStore.currentBranch?.upstream && chain.some(c => !ctx.branchSets.currentBranchLocalOnly.has(c.hash));
        modalStore.openSquash(chain, hasPushedCommits);
      },
      openCherryPick: commits => { modalStore.openCherryPick(commits); },
      startSelectionRebase: (chain, candidates) => startSelectionRebase(chain, candidates, ctx.dropOutline),
    });
  }

  const refs = sortRefsForMenu(commit.refs, branchStore);
  // Ancestors of HEAD (HEAD included): their changes are already in the
  // current branch, so merge / cherry-pick / revert are offered only where
  // they would do something.
  const isOnCurrentBranch = ctx.branchSets.currentBranchCommits.has(commit.hash);
  return [
    ...buildRefMenuItems(commit, refs, {
      headDetached: head.detached,
      currentBranch,
      isOnCurrentBranch,
      checkout: (branch) => checkoutBranch(branch),
      checkoutRemote: (fullName, branch) => checkoutRemoteBranch(fullName, branch),
      checkoutTag,
    }),
    ...joinMenuGroups([commitFlowMenu(refs, head.detached), ...buildCommitMenuGroups(commit, {
      currentBranch,
      isOnCurrentBranch,
      pushableBranches: pushableBranches(commit.hash, currentBranch, ctx.branchSets),
      bisectBadCommit: ctx.bisect.bad,
      fold: ctx.fold,
      mergeFoldState: ctx.mergeFoldState,
      openModal: (modal) => { modalStore.openCommitMenuModal(modal); },
      openInteractiveRebase,
      checkoutDetached,
      startBisect: (bad, good) => { ctx.bisect.start(bad, good); },
      setBisectBad: (hash) => { ctx.bisect.bad = hash; },
      setMergeCollapsed,
    })], refs.length > 0),
  ];
}

/** The menu of a branch label dropped on another; null when that does nothing. */
export function branchDropMenu(source: string, targetBranch: string, localNames: ReadonlySet<string>): MenuItem[] | null {
  const res = resolveDrop(source, targetBranch, localNames);
  if (res.kind === 'ignore') return null;
  const { source: from, target } = res;
  const hasUncommitted = commitStore.hasUncommitted;
  const { mode } = defaultsStore.current.dragMerge;
  return [
    {
      label: t('graph.dragRebaseOnto', { source: from, target }),
      action: () => { modalStore.runDrag({ op: 'rebase', source: from, target }, hasUncommitted); },
    },
    {
      label: t('graph.dragMergeInto', { source: from, target }),
      flag: mode === 'default' ? undefined : `--${mode}`,
      action: () => { modalStore.runDrag({ op: 'merge', source: from, target, mode }, hasUncommitted); },
    },
    MENU_SEPARATOR,
    { label: t('graph.cancelSelection'), action: () => {} },
  ];
}
