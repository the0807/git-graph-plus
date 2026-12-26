import { UNCOMMITTED_HASH } from '../../../src/git/uncommitted';

/** What a graph row's state classes depend on, read once per render. */
export interface RowStateContext {
  hoveredHash: string | null;
  contextMenuHash: string | null;
  focusRingHash: string | null;
  jumpOrigin: string | null;
  selectedCommitHash: string | null;
  /** The multi-selection as a set: every visible row looks itself up on each
   *  hover, and a Shift-click range can hold tens of thousands of commits. */
  selectedSet: ReadonlySet<string>;
  multiSelectArmed: boolean;
  comparing: boolean;
  compareRef1: string | null;
  compareRef2: string | null;
  /** The search's matches; null while no search is active. */
  searchMatchedHashes: ReadonlySet<string> | null;
  searchNavigateHash: string | null;
  currentBranchCommits: ReadonlySet<string>;
  bisectActive: boolean;
  bisectBadCommit: string | null;
  bisectStartBad: string | null;
  bisectStartGood: string | null;
  bisectCulpritHash: string | null;
  /** The rows tinted for a moment, and those fading in (row-effects.svelte.ts). */
  flashing: ReadonlySet<string>;
  arriving: ReadonlySet<string>;
}

/**
 * State classes for a graph row. The commit row and its half in the pinned
 * meta overlay (horizontal-scroll mode) both take them from here, so the two
 * halves of a row never disagree.
 */
export function rowStateClasses(commit: { hash: string; unreachable?: boolean }, ctx: RowStateContext): Record<string, boolean> {
  const hash = commit.hash;
  const inSelection = ctx.selectedSet.has(hash);
  const searching = ctx.searchMatchedHashes !== null;
  const matched = ctx.searchMatchedHashes?.has(hash) ?? false;
  return {
    hovered: ctx.hoveredHash === hash,
    selected: ctx.selectedSet.size > 0 ? inSelection : ctx.selectedCommitHash === hash,
    highlighted: ctx.contextMenuHash === hash,
    'search-match': searching && matched,
    'search-dim': searching && !matched,
    'search-current': ctx.searchNavigateHash === hash,
    'jump-origin': ctx.jumpOrigin === hash,
    'other-branch': !searching && !ctx.currentBranchCommits.has(hash) && hash !== UNCOMMITTED_HASH,
    unreachable: commit.unreachable === true,
    'compare-mode': ctx.multiSelectArmed && !inSelection,
    'compare-base': ctx.multiSelectArmed && inSelection,
    'compare-active': ctx.comparing && (ctx.compareRef1 === hash || ctx.compareRef2 === hash),
    'bisect-mode': ctx.bisectBadCommit !== null && ctx.bisectBadCommit !== hash && hash !== UNCOMMITTED_HASH,
    'bisect-bad': ctx.bisectBadCommit === hash,
    'bisect-start-bad': ctx.bisectActive && ctx.bisectStartBad === hash,
    'bisect-start-good': ctx.bisectActive && ctx.bisectStartGood === hash,
    'bisect-culprit': ctx.bisectCulpritHash !== null && hash.startsWith(ctx.bisectCulpritHash),
    'focus-ring': ctx.focusRingHash === hash,
    'row-flash': ctx.flashing.has(hash),
    'row-arrival': ctx.arriving.has(hash),
  };
}
