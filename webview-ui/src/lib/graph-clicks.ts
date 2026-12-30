import { isUncommittedRow, UNCOMMITTED_HASH } from '../../../src/git/uncommitted';
import { checkoutBranch, checkoutDetached, checkoutRefBadge, checkoutRemoteBranch } from './checkout-flow';
import { isRemoteHead, refLabel } from './ref-badge';
import { commitStore } from './stores/commits.svelte';
import { modalStore } from './stores/modals.svelte';
import { uiStore } from './stores/ui.svelte';
import type { Commit, Ref } from './types';
import type { BisectPick } from './utils/bisect-pick.svelte';
import { getVsCodeApi } from './vscode-api';

interface GraphClicksOptions {
  bisect: BisectPick;
  /** Select one commit. */
  select: (hash: string) => void;
}

/** What clicks and keys on the graph's rows and ref badges do. */
export class GraphClicks {
  /** The row a plain single click just selected, so its double-click may check
   *  it out (#134). Clicks select at once; the second click of a double-click
   *  (MouseEvent.detail >= 2) is ignored instead of toggling the row off again. */
  private dblClickHash: string | null = null;

  constructor(private readonly options: GraphClicksOptions) {}

  row(commit: Commit, e: MouseEvent): void {
    if (e.detail <= 1) this.dblClickHash = null;
    if (this.options.bisect.pickGood(commit.hash)) return;
    if (commit.hash === UNCOMMITTED_HASH) {
      this.openUncommitted();
      return;
    }

    const { worktree } = commit.uncommitted ?? {};
    // No commit either, so it joins no selection of them.
    if (worktree && (e.ctrlKey || e.metaKey || e.shiftKey)) return;

    // In multi-select mode, only modifier clicks change the set. Shift extends
    // the range, Ctrl/Cmd toggles membership. A plain click falls through to the
    // single-select below, which exits the mode and selects just this row.
    if (uiStore.multiSelectArmed && e.shiftKey) {
      uiStore.selectRange(commit.hash, this.commitHashes());
      return;
    }
    if (uiStore.multiSelectArmed && (e.ctrlKey || e.metaKey)) {
      uiStore.toggleHash(commit.hash);
      return;
    }
    // Not armed: Ctrl/Cmd or Shift click promotes to multi-select directly.
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      uiStore.modifierSelect(commit.hash, { range: e.shiftKey, orderedHashes: this.commitHashes(), fallbackAnchor: commitStore.headHash });
      return;
    }
    // Plain click single-selects at once. The second click of a double-click
    // leaves the selection alone, so the row stays selected for the checkout.
    if (e.detail >= 2) return;
    // A double-click in selection / compare mode never checks out.
    const wasMultiSelect = uiStore.multiSelectArmed || uiStore.comparing;
    this.options.select(commit.hash);
    if (!wasMultiSelect) this.dblClickHash = commit.hash;
  }

  // `checkout` is false for a ref-badge double-click with badge checkout off:
  // it only keeps the row selected.
  rowDouble(commit: Commit, checkout = uiStore.dblClickCheckoutCommitRow): void {
    // Only a double-click whose first click plainly selected this row counts:
    // not the uncommitted row, bisect picks, modifier clicks or selection /
    // compare mode (there a double-click is just two membership toggles).
    if (this.dblClickHash !== commit.hash) return;
    this.dblClickHash = null;
    // The first click toggled an already-selected row off; select it back.
    if (uiStore.selectedCommitHash !== commit.hash) this.options.select(commit.hash);
    const { worktree } = commit.uncommitted ?? {};
    if (worktree) {
      getVsCodeApi().postMessage({ type: 'openWorktreeInNewWindow', payload: { path: worktree.path } });
      return;
    }
    // A stash is not a place to check out: detaching HEAD onto its commit
    // leaves the graph on a stash's internal merge.
    if (!checkout || commit.refs.some(r => r.type === 'stash')) return;
    // HEAD's own row is where we already are: nothing to check out (switch to
    // another branch on it with its badge or the context menu instead).
    if (commit.refs.some(r => r.type === 'head')) return;
    const localRefs = commit.refs.filter(r => r.type === 'branch');
    if (localRefs.length === 1) {
      checkoutBranch(localRefs[0].name, false, {}, true);
    } else if (localRefs.length > 1) {
      modalStore.openCheckoutCommit(commit.hash);
    } else {
      const remoteRef = commit.refs.find(r => r.type === 'remote-branch' && !isRemoteHead(r));
      if (remoteRef) {
        checkoutRemoteBranch(refLabel(remoteRef), remoteRef.name);
      } else {
        checkoutDetached(commit.hash);
      }
    }
  }

  rowKey(e: KeyboardEvent, commit: Commit): void {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.key === ' ') e.preventDefault(); // it would scroll the graph
    if (this.options.bisect.pickGood(commit.hash)) return;
    if (commit.hash === UNCOMMITTED_HASH) {
      this.openUncommitted();
    } else {
      this.options.select(commit.hash);
    }
  }

  // Ref badges are label actions (double-click = checkout), not commit selection:
  // a plain click must not bubble to the row, or it selects the commit and opens
  // the bottom panel (and flashes it during a slower double-click, #117). Clicks
  // that mean something to the row still pass through: modifier clicks for
  // multi-select, and picking the good commit while bisect waits for one. With
  // badge checkout off (#134) a badge is just part of the row, so clicks pass too.
  // A stash badge has no checkout, so it is always part of the row.
  badge(e: MouseEvent, ref: Ref): void {
    if (ref.type === 'stash' || !uiStore.dblClickCheckoutRefBadge || this.passesToRow(e)) return;
    e.stopPropagation();
  }

  /** Whether a click on a badge means its row, whatever the badge does. */
  passesToRow(e: MouseEvent): boolean {
    return !!this.options.bisect.bad || e.ctrlKey || e.metaKey || e.shiftKey;
  }

  // A badge double-click checks out its ref. A stash badge acts as its row
  // (the row's double-click selects it), and so does every badge with badge
  // checkout off (#134) or the checked-out branch's, where we already are.
  badgeDouble(e: MouseEvent, commit: Commit, ref: Ref): void {
    if (ref.type === 'stash') return;
    e.stopPropagation();
    if (!uiStore.dblClickCheckoutRefBadge || !checkoutRefBadge(ref)) this.rowDouble(commit, false);
  }

  // Enter or Space on a badge is its double-click. A checkout stops the key
  // there; with badge checkout off (or a badge with nothing to check out) the
  // key reaches the row, which selects the commit.
  badgeKey(e: KeyboardEvent, ref: Ref): void {
    if ((e.key === 'Enter' || e.key === ' ') && uiStore.dblClickCheckoutRefBadge && checkoutRefBadge(ref)) {
      e.stopPropagation();
      e.preventDefault();
    }
  }

  /** What a range is picked from. */
  private commitHashes(): string[] {
    return commitStore.commits.map(c => c.hash).filter(hash => !isUncommittedRow(hash));
  }

  /** The uncommitted-changes row opens VS Code's Source Control view (where
   *  the user stages and commits). A commit whose details are open stays so. */
  private openUncommitted(): void {
    getVsCodeApi().postMessage({ type: 'openScmView' });
  }
}
