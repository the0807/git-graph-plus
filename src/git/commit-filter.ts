import type { Commit, FoldState } from './types';
import { UNCOMMITTED_HASH } from './uncommitted';

export type { FoldState };

// Graph view filters applied to an already-fetched log (#95 + collapsible merges).
// Both hide some commits and reconnect the remaining ones across the gap, so
// buildFullGraph can lay out the result like any other history.
//
// Everything here is iterative: histories can hold linear chains tens of
// thousands of commits long, which would overflow the stack if walked
// recursively.

/** hiddenBy value for commits hidden by Simplify (not by a collapsed merge). */
export const SIMPLIFIED = '__simplified__';

interface GraphFilterOptions {
  collapsed: ReadonlySet<string>;
  simplify: boolean;
}

interface GraphFilterResult {
  /** Visible commits in input order; parents rewired across hidden commits. */
  commits: Commit[];
  /** Kept commit -> number of Simplify-hidden commits directly beneath it. */
  simplifiedCount: Map<string, number>;
  /** Every visible merge that can be folded, with its current state. */
  foldState: Map<string, FoldState>;
  /** Collapsed visible merge -> number of commits hidden under it. */
  collapsedCount: Map<string, number>;
  /** Hidden hash -> outermost collapsed merge hiding it, or SIMPLIFIED. */
  hiddenBy: Map<string, string>;
}

/** The synthetic rows log() adds: the Uncommitted summary and stash entries. */
export function isPinnedRow(commit: Commit): boolean {
  return commit.hash === UNCOMMITTED_HASH || commit.refs.some(r => r.type === 'stash');
}

/** A list of commits by row, so that the walks below read plain numbers: the
 *  history can be long, and looking up every hash on the way takes time. */
interface Rows {
  /** Row of each hash; the last one, for a commit that is listed twice. */
  at: ReadonlyMap<string, number>;
  /** parentRows[firstParent[row]] and on, up to firstParent[row + 1]: the rows
   *  of a commit's parents. -1 for one that isn't listed, or is a parent twice. */
  parentRows: Int32Array;
  firstParent: Int32Array;
  /** How many of the commits listed have it as a parent. */
  children: Int32Array;
  /** The row that stands for the commit at `row`: the same, unless it is listed twice. */
  own(row: number): number;
}

function rowsOf(commits: readonly Commit[]): Rows {
  const at = new Map<string, number>();
  const firstParent = new Int32Array(commits.length + 1);
  for (let row = 0; row < commits.length; row++) {
    at.set(commits[row].hash, row);
    firstParent[row + 1] = firstParent[row] + commits[row].parents.length;
  }
  const parentRows = new Int32Array(firstParent[commits.length]).fill(-1);
  const children = new Int32Array(commits.length);
  for (let row = 0; row < commits.length; row++) {
    const { parents } = commits[row];
    for (let j = 0; j < parents.length; j++) {
      const parent = at.get(parents[j]);
      if (parent === undefined || (j > 0 && parents.indexOf(parents[j]) < j)) continue;
      parentRows[firstParent[row] + j] = parent;
      children[parent]++;
    }
  }
  const own = at.size === commits.length ? (row: number) => row : (row: number) => at.get(commits[row].hash)!;
  return { at, parentRows, firstParent, children, own };
}

/** Marks the rows of the merges that can be folded. M can fold iff some
 *  non-first parent P is loaded and M is P's only child: any other child of P
 *  either reaches P from M's first parent or keeps P visible, so folding
 *  through P would hide nothing. */
function expandableRows(commits: readonly Commit[], { at, children, own }: Rows): Uint8Array {
  const expandable = new Uint8Array(commits.length);
  for (let row = 0; row < commits.length; row++) {
    const { parents } = commits[row];
    if (parents.length < 2 || isPinnedRow(commits[row])) continue;
    for (let j = 1; j < parents.length; j++) {
      const parent = at.get(parents[j]);
      if (parent !== undefined && children[parent] === 1) {
        expandable[own(row)] = 1;
        break;
      }
    }
  }
  return expandable;
}

/** Merges in the loaded window that collapsing would actually shrink. */
export function expandableMerges(raw: readonly Commit[]): Set<string> {
  const rows = rowsOf(raw);
  const expandable = expandableRows(raw, rows);
  return new Set(raw.filter((_, row) => expandable[rows.own(row)]).map(c => c.hash));
}

/**
 * The commits that folding the merges at `folding` hides, in the order they
 * were found, each with the outermost fold that hides it. A commit is hidden
 * once every child edge into it is either dropped (a collapsed merge's
 * non-first parent) or comes from a hidden child.
 */
function hideFolded(raw: readonly Commit[], rows: Rows, folding: readonly number[], collapsed: Uint8Array): Map<string, string> {
  const { parentRows, firstParent } = rows;
  const pending = rows.children.slice();
  /** The row of the merge that hides a row, or -1. */
  const by = new Int32Array(raw.length).fill(-1);
  const found: number[] = [];
  const queue: number[] = [];
  const settle = (parent: number, merge: number) => {
    if (parent < 0 || --pending[parent] !== 0 || by[parent] >= 0 || isPinnedRow(raw[parent])) return;
    by[parent] = merge;
    found.push(parent);
    queue.push(parent);
  };
  for (const merge of folding) {
    for (let k = firstParent[merge] + 1; k < firstParent[merge + 1]; k++) settle(parentRows[k], merge);
  }
  while (queue.length > 0) {
    const row = queue.pop()!;
    // A collapsed merge's non-first parents were settled when it was folded;
    // settling them again would count those edges twice.
    const end = collapsed[row] ? firstParent[row] + 1 : firstParent[row + 1];
    for (let k = firstParent[row]; k < end; k++) settle(parentRows[k], by[row]);
  }
  // Attribute each hidden commit to the outermost fold: a merge hidden by
  // another fold passes its commits up to that one.
  const outermost = (merge: number): number => {
    let top = merge;
    while (by[top] >= 0) top = by[top];
    for (let row = merge; row !== top;) {
      const next = by[row];
      by[row] = top;
      row = next;
    }
    return top;
  };
  return new Map(found.map(row => [raw[row].hash, raw[outermost(by[row])].hash]));
}

export function applyGraphFilters(raw: Commit[], opts: GraphFilterOptions): GraphFilterResult {
  const rows = rowsOf(raw);
  const expandable = expandableRows(raw, rows);

  const simplifiedCount = new Map<string, number>();
  const foldState = new Map<string, FoldState>();
  const collapsedCount = new Map<string, number>();

  // ── Collapse ──
  const folding: number[] = [];
  const collapsed = new Uint8Array(raw.length);
  for (const hash of opts.collapsed) {
    const row = rows.at.get(hash);
    if (row === undefined || !expandable[row]) continue;
    folding.push(row);
    collapsed[row] = 1;
  }
  const hiddenBy = folding.length > 0 ? hideFolded(raw, rows, folding, collapsed) : new Map<string, string>();

  let visible: Commit[] = folding.length > 0 ? [] : raw;
  for (let row = 0; row < raw.length; row++) {
    const commit = raw[row];
    const own = rows.own(row);
    if (folding.length > 0) {
      if (hiddenBy.has(commit.hash)) continue;
      visible.push(collapsed[own] ? { ...commit, parents: [commit.parents[0]] } : commit);
    }
    if (expandable[own]) foldState.set(commit.hash, collapsed[own] ? 'collapsed' : 'expanded');
  }
  for (const by of hiddenBy.values()) {
    collapsedCount.set(by, (collapsedCount.get(by) ?? 0) + 1);
  }

  // ── Simplify ──
  if (opts.simplify) {
    visible = visible.length > 2
      ? simplify(visible, visible === raw ? rows : rowsOf(visible), foldState, hiddenBy, simplifiedCount)
      : [...visible];
  } else if (hiddenBy.size === 0) {
    // Nothing went: the same array, by which the caller knows.
    visible = raw;
  }

  return { commits: visible, simplifiedCount, foldState, collapsedCount, hiddenBy };
}

function simplify(
  visible: readonly Commit[],
  { at, parentRows, firstParent, children, own }: Rows,
  foldState: ReadonlyMap<string, FoldState>,
  hiddenBy: Map<string, string>,
  simplifiedCount: Map<string, number>,
): Commit[] {
  // A visible merge's non-first parents stay: hiding that branch would resolve
  // it back to the fork point, usually the merge's own first parent, and the
  // expanded merge would draw as a straight line. (A collapsed merge has
  // already dropped these parents.)
  const branchTip = new Uint8Array(visible.length);
  for (const { parents } of visible) {
    for (let j = 1; j < parents.length; j++) {
      const row = at.get(parents[j]);
      if (row !== undefined) branchTip[row] = 1;
    }
  }

  const keep = new Uint8Array(visible.length);
  for (let i = 0; i < visible.length; i++) {
    const commit = visible[i];
    const row = own(i);
    if (
      i === 0 || i === visible.length - 1
      || isPinnedRow(commit)
      || commit.refs.length > 0
      || commit.parents.length > 1
      || children[row] !== 1
      || branchTip[row]
      || foldState.has(commit.hash)
    ) {
      keep[row] = 1;
    } else {
      hiddenBy.set(commit.hash, SIMPLIFIED);
    }
  }

  // Nearest kept ancestor of each hidden commit, and how many hidden commits
  // lie on the way. Hidden commits have at most one parent and one child, so
  // each hidden run is a single chain owned by one kept child; memoize so each
  // chain is walked once. target null = the chain ends at a parentless root.
  const targets = new Array<string | null>(visible.length).fill(null);
  /** 0: not walked yet. */
  const hops = new Int32Array(visible.length);
  const resolve = (parent: string): { target: string | null; count: number } => {
    const path: number[] = [];
    let row = at.get(parent) ?? -1;
    let target: string | null = parent;
    let count = 0;
    while (row >= 0 && !keep[row]) {
      if (hops[row] > 0) { target = targets[row]; count = hops[row]; break; }
      path.push(row);
      const { parents } = visible[row];
      target = parents.length > 0 ? parents[0] : null;
      row = parents.length > 0 ? parentRows[firstParent[row]] : -1;
    }
    for (let i = path.length - 1; i >= 0; i--) {
      targets[path[i]] = target;
      hops[path[i]] = ++count;
    }
    return { target, count };
  };

  const out: Commit[] = [];
  for (let i = 0; i < visible.length; i++) {
    const commit = visible[i];
    if (!keep[own(i)]) continue;
    const parents: string[] = [];
    let changed = false;
    let hidden = 0;
    for (const parent of commit.parents) {
      const { target, count } = resolve(parent);
      hidden += count;
      if (target !== parent) changed = true;
      if (target === null || parents.includes(target)) { changed = true; continue; }
      parents.push(target);
    }
    if (hidden > 0) simplifiedCount.set(commit.hash, hidden);
    out.push(changed ? { ...commit, parents } : commit);
  }
  return out;
}
