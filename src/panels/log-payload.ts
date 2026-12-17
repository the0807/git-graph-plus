import { buildFullGraph, emptyGraph, type FullGraphData } from '../git/git-graph-builder';
import { applyGraphFilters, SIMPLIFIED } from '../git/commit-filter';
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

/** The graph view filters: collapsed merges and Simplify (#95). */
export interface GraphView {
  collapsed: Set<string>;
  simplify: boolean;
}

/** Layout of an unfiltered log, reused while every view filter is off. */
export interface LayoutCache {
  raw: Commit[];
  data: FullGraphData;
}

/**
 * The logData payload for `raw` under `view`, and the layout cache to keep.
 * The layout of the unfiltered log is reused from `cache` when it is for the
 * same commits, so toggling a filter off doesn't lay the graph out again.
 */
export function buildLogPayload(
  raw: RawLog,
  view: GraphView,
  cache: LayoutCache | null,
  branchColor: (name: string) => string | undefined,
  viewOnly = false,
): { payload: CommitGraphData; cache: LayoutCache | null } {
  const { commits } = raw;
  const filtered = applyGraphFilters(commits, view);
  let layout: FullGraphData;
  if (filtered.commits.length === 0) {
    layout = emptyGraph();
  } else if (filtered.commits === commits && cache?.raw === commits) {
    layout = cache.data;
  } else {
    layout = buildFullGraph(filtered.commits, branchColor, { foldState: filtered.foldState });
    if (filtered.commits === commits) cache = { raw: commits, data: layout };
  }
  // The graph is laid out from the rewired parents, but the webview gets
  // every commit's real parents (squash, rebase base and details rely on
  // them); the rewired ones go separately for topology walks.
  let visibleCommits = filtered.commits;
  let graphParents: Record<string, string[]> | undefined;
  if (filtered.commits !== commits) {
    const rawByHash = new Map(commits.map(c => [c.hash, c] as const));
    visibleCommits = filtered.commits.map(c => {
      const real = rawByHash.get(c.hash)!;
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
    paths: layout.paths,
    links: layout.links,
    dots: layout.dots,
    commitLeftMargin: layout.commitLeftMargin,
    remoteFilter: raw.remoteFilter,
    // Always an array, so a filter pruned to nothing (its branches are gone)
    // clears the webview's copy too; logData leaves it alone when undefined.
    branches: raw.branchFilter ?? [],
    simplifyGraph: view.simplify,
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
