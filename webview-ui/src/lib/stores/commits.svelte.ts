import type { Commit, CommitGraphData, GraphPathData, GraphLinkData, GraphDotData } from '../types';
import { UNCOMMITTED_HASH } from '../../../../src/git/uncommitted';
import { getVsCodeApi } from '../vscode-api';
import { setAbbrevLength } from '../utils/hash-abbrev.svelte';
import { resetToFresh } from './reset-store';

class CommitStore {
  // $state.raw: these arrays hold the whole loaded log (often tens of thousands
  // of objects) and are only ever replaced wholesale by setData, never mutated
  // in place. A deep $state proxy would wrap every commit/point on access and
  // make each one a DataCloneError waiting to happen in postMessage.
  commits = $state.raw<Commit[]>([]);
  paths = $state.raw<GraphPathData[]>([]);
  links = $state.raw<GraphLinkData[]>([]);
  dots = $state.raw<GraphDotData[]>([]);
  commitLeftMargin = $state.raw<number[]>([]);
  loading = $state(false);
  loadingMore = $state(false);
  /** The last read of the log failed. */
  loadFailed = $state(false);
  hasMore = $state(false);
  currentLimit = $state(0);
  notGitRepo = $state(false);
  // Graph view state (#95 Simplify + collapsed merges), owned by the extension.
  // Raw for the same reason as the arrays above: replaced whole by setData,
  // and a deep proxy would add a signal for every hash a lookup misses
  // (graphCommits looks up every loaded commit).
  simplifyGraph = $state(false);
  /** Full refs of the branches pinned to the left, leftmost first. */
  pinnedBranches = $state.raw<readonly string[]>([]);
  collapsedCount = $state.raw<Record<string, number>>({});
  simplifiedCount = $state.raw<Record<string, number>>({});
  hiddenHashes = $state.raw<Set<string>>(new Set());
  graphParents = $state.raw<Record<string, string[]>>({});

  /** Commits with parents as the graph draws them (across hidden commits).
   *  For topology walks only; git actions and details use `commits`. */
  graphCommits = $derived.by<Commit[]>(() => {
    const overrides = this.graphParents;
    if (Object.keys(overrides).length === 0) return this.commits;
    return this.commits.map(c => (overrides[c.hash] ? { ...c, parents: overrides[c.hash] } : c));
  });

  // Hash → commit map derived from the array so it auto-rebuilds whether
  // callers replace via setData() or assign `commits` directly (the latter
  // happens in tests and in some webview flows).
  private commitByHash = $derived.by(() => {
    const m = new Map<string, Commit>();
    for (const c of this.commits) m.set(c.hash, c);
    return m;
  });

  // Hash → row index; dots share the commits' order.
  private indexByHash = $derived.by(() => {
    const m = new Map<string, number>();
    this.commits.forEach((c, i) => m.set(c.hash, i));
    return m;
  });

  /** The graph node drawn for `hash`, if the loaded log has that commit. */
  dotOf(hash: string): GraphDotData | undefined {
    const i = this.indexByHash.get(hash);
    return i === undefined ? undefined : this.dots[i];
  }

  setData(data: CommitGraphData) {
    this.commits = data.commits;
    // git lengthens %h past the repo's abbreviation only to keep a hash
    // unique, so the shortest one is that abbreviation.
    let abbrev = 0;
    for (const c of data.commits) {
      const n = c.abbreviatedHash?.length ?? 0;
      if (n > 0 && (abbrev === 0 || n < abbrev)) abbrev = n;
    }
    if (abbrev > 0) setAbbrevLength(abbrev);
    this.paths = data.paths ?? [];
    this.links = data.links ?? [];
    this.dots = data.dots ?? [];
    this.commitLeftMargin = data.commitLeftMargin ?? [];
    this.hasMore = data.hasMore ?? false;
    if (data.currentLimit) this.currentLimit = data.currentLimit;
    if (data.simplifyGraph !== undefined) this.simplifyGraph = data.simplifyGraph;
    if (data.pinnedBranches !== undefined) this.pinnedBranches = data.pinnedBranches;
    this.collapsedCount = data.collapsedCount ?? {};
    this.simplifiedCount = data.simplifiedCount ?? {};
    this.hiddenHashes = new Set(data.hiddenHashes ?? []);
    this.graphParents = data.graphParents ?? {};
    if (!data.viewOnly) {
      this.loading = false;
      this.loadingMore = false;
      this.loadFailed = false;
    }
    this.notGitRepo = false;
    this.settlePendingUnhide();
  }

  /** Whether the shown log has the "Uncommitted changes" row (always first). */
  get hasUncommitted(): boolean {
    return this.commits[0]?.hash === UNCOMMITTED_HASH;
  }

  /** Swap in a new row of uncommitted changes (its count changed) without
   *  touching the graph. A no-op when the shown log has no such row, e.g. a
   *  pinned "Show in Graph" slice. */
  replaceUncommittedRow(row: Commit) {
    const at = this.indexByHash.get(row.hash);
    if (at === undefined) return;
    const commits = [...this.commits];
    commits[at] = row;
    this.commits = commits;
  }

  // A jump whose target is hidden by Simplify or a collapsed merge (#95): the
  // extension is asked to unhide it, and the jump runs on the next payload if
  // that shows the commit. Any next payload settles it, so it never fires late.
  private pendingUnhide: { hash: string; run: () => void } | null = null;

  ensureVisible(hash: string, run: () => void) {
    if (!this.hiddenHashes.has(hash)) { run(); return; }
    this.pendingUnhide = { hash, run };
    getVsCodeApi().postMessage({ type: 'revealHidden', payload: { hash } });
  }

  private settlePendingUnhide() {
    const pending = this.pendingUnhide;
    if (!pending) return;
    this.pendingUnhide = null;
    if (!this.hiddenHashes.has(pending.hash) && this.getCommit(pending.hash)) pending.run();
  }

  setLoading(value: boolean) {
    this.loading = value;
  }

  setLoadingMore(value: boolean) {
    this.loadingMore = value;
  }

  /** The log asked for is not coming. */
  failLoading() {
    this.loading = false;
    this.loadingMore = false;
    this.loadFailed = true;
  }

  getCommit(hash: string): Commit | undefined {
    return this.commitByHash.get(hash);
  }

  // Read-only hash→Commit map for callers that need bulk lookups (e.g. squash
  // chain validation). Backed by the same derived map as getCommit().
  get commitMap(): ReadonlyMap<string, Commit> {
    return this.commitByHash;
  }

  // Recomputed only when commits changes, not on every access (it's read from
  // several places in CommitGraph). Keys off the `head` ref so it works for
  // detached HEAD too; null when no loaded commit is HEAD (e.g. filtered out).
  private _headHash = $derived.by<string | null>(() => {
    for (const c of this.commits) {
      if (c.refs.some((r) => r.type === 'head')) return c.hash;
    }
    return null;
  });

  /** Hash of the loaded commit currently at HEAD. */
  get headHash(): string | null {
    return this._headHash;
  }

  /** Back to a new store's state, for test isolation only. */
  reset(): void {
    resetToFresh(this, new CommitStore());
  }
}

export const commitStore = new CommitStore();
