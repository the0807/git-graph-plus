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

export interface GraphFilterOptions {
  collapsed: ReadonlySet<string>;
  simplify: boolean;
}

export interface GraphFilterResult {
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

/** Distinct in-window children of every commit, keyed by hash. */
function childrenOf(commits: readonly Commit[], inWindow: ReadonlySet<string>): Map<string, string[]> {
  const children = new Map<string, string[]>();
  for (const commit of commits) {
    const seen = new Set<string>();
    for (const parent of commit.parents) {
      if (!inWindow.has(parent) || seen.has(parent)) continue;
      seen.add(parent);
      let list = children.get(parent);
      if (!list) children.set(parent, list = []);
      list.push(commit.hash);
    }
  }
  return children;
}

function expandableIn(commits: readonly Commit[], inWindow: ReadonlySet<string>, children: Map<string, string[]>): Set<string> {
  // M can fold iff some non-first parent P is loaded and M is P's only child:
  // any other child of P either reaches P from M's first parent or keeps P
  // visible, so folding through P would hide nothing.
  const result = new Set<string>();
  for (const commit of commits) {
    if (commit.parents.length < 2 || isPinnedRow(commit)) continue;
    for (let j = 1; j < commit.parents.length; j++) {
      const p = commit.parents[j];
      if (inWindow.has(p) && children.get(p)?.length === 1) {
        result.add(commit.hash);
        break;
      }
    }
  }
  return result;
}

/** Merges in the loaded window that collapsing would actually shrink. */
export function expandableMerges(raw: readonly Commit[]): Set<string> {
  const inWindow = new Set(raw.map(c => c.hash));
  return expandableIn(raw, inWindow, childrenOf(raw, inWindow));
}

export function applyGraphFilters(raw: readonly Commit[], opts: GraphFilterOptions): GraphFilterResult {
  const inWindow = new Set(raw.map(c => c.hash));
  const byHash = new Map(raw.map(c => [c.hash, c] as const));
  const children = childrenOf(raw, inWindow);
  const expandable = expandableIn(raw, inWindow, children);

  const hiddenBy = new Map<string, string>();
  const simplifiedCount = new Map<string, number>();
  const foldState = new Map<string, FoldState>();
  const collapsedCount = new Map<string, number>();

  // ── Collapse ──
  // A commit is hidden once every child edge into it is either dropped (a
  // collapsed merge's non-first parent) or comes from a hidden child.
  const folding = [...opts.collapsed].filter(h => expandable.has(h));
  const collapsedSet = new Set(folding);
  if (folding.length > 0) {
    const pending = new Map<string, number>();
    for (const [hash, list] of children) pending.set(hash, list.length);
    const queue: string[] = [];
    const settle = (parent: string, by: string) => {
      const left = (pending.get(parent) ?? 0) - 1;
      pending.set(parent, left);
      if (left === 0 && !hiddenBy.has(parent) && !isPinnedRow(byHash.get(parent)!)) {
        hiddenBy.set(parent, by);
        queue.push(parent);
      }
    };
    for (const m of folding) {
      const seen = new Set<string>([byHash.get(m)!.parents[0]]);
      for (const p of byHash.get(m)!.parents.slice(1)) {
        if (!inWindow.has(p) || seen.has(p)) continue;
        seen.add(p);
        settle(p, m);
      }
    }
    while (queue.length > 0) {
      const h = queue.pop()!;
      const seen = new Set<string>();
      // A collapsed merge's non-first parents were settled when it was folded;
      // settling them again would count those edges twice.
      const parents = collapsedSet.has(h) ? byHash.get(h)!.parents.slice(0, 1) : byHash.get(h)!.parents;
      for (const p of parents) {
        if (!inWindow.has(p) || seen.has(p)) continue;
        seen.add(p);
        settle(p, hiddenBy.get(h)!);
      }
    }
    // Attribute each hidden commit to the outermost fold: a merge hidden by
    // another fold passes its commits up to that one.
    const root = new Map<string, string>();
    const outermost = (merge: string): string => {
      const path: string[] = [];
      let m = merge;
      while (hiddenBy.has(m) && !root.has(m)) { path.push(m); m = hiddenBy.get(m)!; }
      const top = root.get(m) ?? m;
      for (const p of path) root.set(p, top);
      return top;
    };
    for (const [h, by] of hiddenBy) hiddenBy.set(h, outermost(by));
  }

  let visible: Commit[] = [];
  for (const commit of raw) {
    if (hiddenBy.has(commit.hash)) continue;
    visible.push(collapsedSet.has(commit.hash) ? { ...commit, parents: [commit.parents[0]] } : commit);
    if (expandable.has(commit.hash)) {
      foldState.set(commit.hash, collapsedSet.has(commit.hash) ? 'collapsed' : 'expanded');
    }
  }
  for (const by of hiddenBy.values()) {
    collapsedCount.set(by, (collapsedCount.get(by) ?? 0) + 1);
  }

  // ── Simplify ──
  if (opts.simplify && visible.length > 2) {
    visible = simplify(visible, foldState, hiddenBy, simplifiedCount);
  }

  if (hiddenBy.size === 0 && !opts.simplify) {
    return { commits: raw as Commit[], simplifiedCount, foldState, collapsedCount, hiddenBy };
  }
  return { commits: visible, simplifiedCount, foldState, collapsedCount, hiddenBy };
}

function simplify(
  visible: Commit[],
  foldState: ReadonlyMap<string, FoldState>,
  hiddenBy: Map<string, string>,
  simplifiedCount: Map<string, number>,
): Commit[] {
  const inView = new Set(visible.map(c => c.hash));
  const byHash = new Map(visible.map(c => [c.hash, c] as const));
  const children = childrenOf(visible, inView);

  // A visible merge's non-first parents stay: hiding that branch would resolve
  // it back to the fork point, usually the merge's own first parent, and the
  // expanded merge would draw as a straight line. (A collapsed merge has
  // already dropped these parents.)
  const branchTips = new Set<string>();
  for (const commit of visible) {
    for (let j = 1; j < commit.parents.length; j++) branchTips.add(commit.parents[j]);
  }

  const keep = new Set<string>();
  for (let i = 0; i < visible.length; i++) {
    const commit = visible[i];
    if (
      i === 0 || i === visible.length - 1
      || isPinnedRow(commit)
      || commit.refs.length > 0
      || commit.parents.length > 1
      || (children.get(commit.hash)?.length ?? 0) !== 1
      || foldState.has(commit.hash)
      || branchTips.has(commit.hash)
    ) {
      keep.add(commit.hash);
    } else {
      hiddenBy.set(commit.hash, SIMPLIFIED);
    }
  }

  // Nearest kept ancestor of each hidden commit, and how many hidden commits
  // lie on the way. Hidden commits have at most one parent and one child, so
  // each hidden run is a single chain owned by one kept child; memoize so each
  // chain is walked once. target null = the chain ends at a parentless root.
  const nearest = new Map<string, { target: string | null; hops: number }>();
  const resolve = (start: string): { target: string | null; hops: number } => {
    const path: string[] = [];
    let cur: string | undefined = start;
    let end: { target: string | null; hops: number } = { target: null, hops: 0 };
    while (cur !== undefined) {
      if (keep.has(cur) || !inView.has(cur)) { end = { target: cur, hops: 0 }; break; }
      const memo = nearest.get(cur);
      if (memo) { end = memo; break; }
      path.push(cur);
      cur = byHash.get(cur)!.parents[0];
    }
    for (let i = path.length - 1; i >= 0; i--) {
      end = { target: end.target, hops: end.hops + 1 };
      nearest.set(path[i], end);
    }
    return end;
  };

  const out: Commit[] = [];
  for (const commit of visible) {
    if (!keep.has(commit.hash)) continue;
    const parents: string[] = [];
    let changed = false;
    let hidden = 0;
    for (const parent of commit.parents) {
      const { target, hops } = resolve(parent);
      hidden += hops;
      if (target !== parent) changed = true;
      if (target === null || parents.includes(target)) { changed = true; continue; }
      parents.push(target);
    }
    if (hidden > 0) simplifiedCount.set(commit.hash, hidden);
    out.push(changed ? { ...commit, parents } : commit);
  }
  return out;
}
