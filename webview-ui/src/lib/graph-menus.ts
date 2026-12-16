import type { MenuItem } from '../components/common/ContextMenu.svelte';
import { UNCOMMITTED_HASH } from '../../../src/git/uncommitted';
import type { Commit } from './types';
import { t } from './i18n/index.svelte';
import { MENU_SEPARATOR } from './menu';
import { branchStore } from './stores/branches.svelte';
import { commitStore } from './stores/commits.svelte';
import { modalStore } from './stores/modals.svelte';
import { uiStore } from './stores/ui.svelte';
import { getSquashChain } from './utils/squash';
import { chainBranches } from './utils/branchChain';
import { getVsCodeApi } from './vscode-api';

/** What the multi-selection menu needs from the graph around it. */
export interface MultiSelectMenuContext {
  /** The graph's rows in display order (newest first). */
  displayCommits: readonly Commit[];
  /** Hashes reachable from HEAD. */
  currentBranchCommits: ReadonlySet<string>;
  openSquash(chain: Commit[]): void;
  /** `commits` oldest first. */
  openCherryPick(commits: string[]): void;
  /** Interactive rebase of the selected chain, on one of the branches that contain it. */
  startSelectionRebase(chain: Commit[], candidates: string[]): void;
}

/** The menu shown when the right-clicked commit is part of a 2+ commit selection. */
export function buildMultiSelectMenu(ctx: MultiSelectMenuContext): MenuItem[] {
  const sel = uiStore.selectedCommitHashes;
  const selected = new Set(sel);
  const items: MenuItem[] = [];

  // Toggle the bottom panel showing the comparison of the selected commits.
  items.push({
    label: uiStore.showBottomPanel ? t('graph.hideChanges') : t('graph.viewChanges'),
    action: () => { uiStore.showBottomPanel = !uiStore.showBottomPanel; },
  });
  items.push(MENU_SEPARATOR);

  const chain = getSquashChain(sel, commitStore.commitMap);
  if (chain) {
    items.push({
      label: t('graph.squashCommits', { count: String(chain.length) }),
      action: () => { ctx.openSquash(chain); },
    });
    const head = chain[chain.length - 1].hash;
    // BranchInfo.hash is the abbreviated object name; commitMap is keyed by
    // the full hash. Resolve each local branch tip to its full hash so the
    // first-parent walk can start, falling back to the abbreviated value
    // (no match) when the tip is outside the loaded commit range.
    const fullByAbbrev = new Map(commitStore.commits.map(c => [c.abbreviatedHash, c.hash]));
    const localBranchTips = branchStore.localBranches.map(b => ({
      name: b.name,
      hash: fullByAbbrev.get(b.hash) ?? b.hash,
    }));
    const candidates = chainBranches(head, commitStore.commitMap, localBranchTips);
    if (candidates.length >= 1) {
      items.push({
        label: t('graph.interactiveRebaseSelection', { count: String(chain.length) }),
        action: () => { ctx.startSelectionRebase(chain, candidates); },
      });
    }
  }
  // Commits already in HEAD's history have nothing to apply, so a
  // selection that includes any of them is not offered for cherry-pick.
  if (!sel.some(h => ctx.currentBranchCommits.has(h))) {
    // Oldest→newest (display order is newest-first), without the synthetic
    // uncommitted-changes row.
    const orderedOldestFirst = ctx.displayCommits
      .filter(c => c.hash !== UNCOMMITTED_HASH && selected.has(c.hash))
      .map(c => c.hash)
      .reverse();
    items.push({
      label: t('graph.cherryPickCommits', { count: String(sel.length) }),
      action: () => { ctx.openCherryPick(orderedOldestFirst); },
    });
  }
  items.push(MENU_SEPARATOR);
  items.push({
    label: t('graph.cancelSelection'),
    action: () => { uiStore.exitMultiSelect(); },
  });

  return items;
}

/**
 * The menu of the uncommitted-changes row: stash the changes, and amend the
 * last commit when there is one. `closeMenu` runs before either action.
 */
export function buildUncommittedMenu(closeMenu: () => void): MenuItem[] {
  // Stash is always available: the row only renders when there are uncommitted
  // changes to stash.
  const items: MenuItem[] = [{
    label: t('graph.stash'),
    action: () => {
      closeMenu();
      modalStore.openStashSave();
    },
  }];

  const headCommit = commitStore.commits.find(c => c.refs.some(r => r.type === 'head'));
  if (headCommit) { // amend needs a HEAD commit (skip on empty repo / no HEAD loaded)
    const cur = branchStore.currentBranch;
    // HEAD is "pushed" when the branch tracks an existing upstream and is not ahead of it.
    const isPushed = !!cur?.upstream && !cur?.upstreamGone && (cur?.ahead ?? 0) === 0;
    const fullMessage = headCommit.body ? `${headCommit.subject}\n\n${headCommit.body}` : headCommit.subject;
    const ref = cur?.name ?? headCommit.abbreviatedHash;
    items.push({
      label: t('graph.amendRef', { ref }),
      action: () => {
        closeMenu();
        modalStore.openAmend({ hash: headCommit.hash, subject: headCommit.subject, message: fullMessage, isPushed });
        getVsCodeApi().postMessage({ type: 'openScmView', payload: { returnFocus: true } });
      },
    });
  }
  return items;
}
