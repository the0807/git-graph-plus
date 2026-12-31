import { buildFullGraph, emptyGraph, type FullGraphData } from '../git/git-graph-builder';
import { branchPairs } from '../git/branch-pairs';
import { packDots } from '../git/graph-dots';
import { packPaths } from '../git/graph-paths';
import { applyGraphFilters, SIMPLIFIED } from '../git/commit-filter';
import { insertWorktreeRows, worktreeRowsKey } from '../git/worktree-rows';
import type { PinnedBranch } from '../git/pinned-lanes';
import type { BranchInfo, Commit, CommitGraphData } from '../git/types';

/** A normal (unpinned) log as git returned it, before any view filter. */
export interface RawLog {
  commits: Commit[];
  branches: BranchInfo[];
  hasMore: boolean;
  remoteFilter: string[] | undefined;
  branchFilter: string[] | undefined;
  /** The window size of the request that loaded it. */
  limit: number;
}

/**
 * Whether a working-tree/index edit can be shown by swapping the
 * "Uncommitted changes" row into the last loaded log: that log must exist and
 * be the window and filters the graph asks for now. Such an edit can't move
 * any commit or ref, so re-running `git log` over the whole window on every
 * save would only repeat it.
 */
export function canSwapUncommittedRow(
  raw: RawLog | null,
  want: { limit: number; remoteFilter: string[] | undefined; branchFilter: string[] | undefined },
): raw is RawLog {
  const sameFilter = (a: string[] | undefined, b: string[] | undefined) =>
    (a ?? []).length === (b ?? []).length && (a ?? []).every((v, i) => v === (b ?? [])[i]);
  return !!raw && raw.limit === want.limit
    && sameFilter(raw.remoteFilter, want.remoteFilter) && sameFilter(raw.branchFilter, want.branchFilter);
}

/** How the graph shows the log: collapsed merges and Simplify (#95), and the
 *  branches pinned to the left. */
export interface GraphView {
  collapsed: Set<string>;
  simplify: boolean;
  pinnedBranches: readonly string[];
  /** The uncommitted changes of other worktrees (git/worktree-rows.ts). */
  worktreeRows: readonly Commit[];
}

/** A layout as the webview gets it. */
export type PackedGraph = Pick<CommitGraphData, 'paths' | 'links' | 'dots' | 'commitLeftMargin'>;

export function packGraph({ paths, links, dots, commitLeftMargin }: FullGraphData): PackedGraph {
  return { paths: packPaths(paths), links, dots: packDots(dots), commitLeftMargin };
}

/** Layout of an unfiltered log, reused while every view filter is off. */
export interface LayoutCache {
  raw: Commit[];
  /** The pinned branches and their pairs, joined. */
  pins: string;
  /** The rows of other worktrees in it (worktreeRowsKey). */
  worktrees: string;
  data: PackedGraph;
}

/**
 * The logData payload for `raw` under `view`, and the layout cache to keep.
 * The layout of the unfiltered log is reused from `cache` when it is for the
 * same commits and pinned branches, so toggling a filter off doesn't lay the graph out again.
 */
export function buildLogPayload(
  raw: RawLog,
  view: GraphView,
  cache: LayoutCache | null,
  branchColor: (name: string) => string | undefined,
  viewOnly = false,
): { payload: CommitGraphData; cache: LayoutCache | null } {
  const { commits } = raw;
  const { pinnedBranches } = view;
  const pairs = pinnedBranches.length > 0 ? branchPairs(raw.branches) : null;
  const pinned = pinnedBranches.map((ref): PinnedBranch => [ref, pairs?.get(ref)]);
  const pins = pinned.flat().join(' ');
  const filtered = applyGraphFilters(commits, view);
  // Added last, so no filter has to know them. A hidden commit hides its row.
  const rows = insertWorktreeRows(filtered.commits, view.worktreeRows);
  const worktrees = worktreeRowsKey(view.worktreeRows);
  let layout: PackedGraph;
  if (rows.length === 0) {
    layout = packGraph(emptyGraph());
  } else if (filtered.commits === commits && cache?.raw === commits && cache.pins === pins && cache.worktrees === worktrees) {
    layout = cache.data;
  } else {
    layout = packGraph(buildFullGraph(rows, branchColor, { foldState: filtered.foldState, pinnedBranches: pinned }));
    if (filtered.commits === commits) cache = { raw: commits, pins, worktrees, data: layout };
  }
  // The graph is laid out from the rewired parents, but the webview gets
  // every commit's real parents (squash, rebase base and details rely on
  // them); the rewired ones go separately for topology walks.
  let visibleCommits = rows;
  let graphParents: Record<string, string[]> | undefined;
  if (filtered.commits !== commits) {
    const rawByHash = new Map(commits.map(c => [c.hash, c] as const));
    visibleCommits = rows.map(c => {
      const real = rawByHash.get(c.hash) ?? c;
      if (real !== c) (graphParents ??= {})[c.hash] = c.parents;
      return real;
    });
  }
  const payload: CommitGraphData = {
    commits: visibleCommits,
    hasMore: raw.hasMore,
    // The window size of the request that loaded this log, not a newer
    // in-flight Load more's (a toggle can re-post while one is running).
    currentLimit: raw.limit,
    ...layout,
    remoteFilter: raw.remoteFilter,
    // Always an array, so a filter pruned to nothing (its branches are gone)
    // clears the webview's copy too; logData leaves it alone when undefined.
    branches: raw.branchFilter ?? [],
    simplifyGraph: view.simplify,
    pinnedBranches: [...pinnedBranches],
  };
  if (filtered.collapsedCount.size > 0) payload.collapsedCount = Object.fromEntries(filtered.collapsedCount);
  if (filtered.simplifiedCount.size > 0) payload.simplifiedCount = Object.fromEntries(filtered.simplifiedCount);
  if (filtered.hiddenBy.size > 0) payload.hiddenHashes = [...filtered.hiddenBy.keys()];
  if (graphParents) payload.graphParents = graphParents;
  if (viewOnly) payload.viewOnly = true;
  return { payload, cache };
}

/** Expand folds (outermost first) and/or turn Simplify off in `view` until
 *  `hash` shows in `commits`. */
export function unhideCommit(commits: Commit[], view: GraphView, hash: string): void {
  for (let guard = view.collapsed.size + 1; guard >= 0; guard--) {
    const by = applyGraphFilters(commits, view).hiddenBy.get(hash);
    if (by === undefined) return;
    if (by === SIMPLIFIED) view.simplify = false;
    else view.collapsed.delete(by);
  }
}
