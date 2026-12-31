import { isLocalBranch } from '../../../../src/git/branch-kind';
import { remoteBranchName } from '../ref-badge';
import { rowsByHash } from './row-index';
import type { BranchInfo, Commit, LocalBranch } from '../types';

/** Which drawn commits belong to the current branch and how they relate to its upstream. */
export type BranchSets = {
  /** Reachable from HEAD. */
  currentBranchCommits: Set<string>;
  /** On the current branch but not on its upstream (not pushed yet). */
  currentBranchLocalOnly: Set<string>;
  /** On the upstream but not on the current branch (not pulled yet). */
  currentBranchRemoteAhead: Set<string>;
};

/** The drawn commits a walk came by, as marks by row, and their parents that aren't drawn. */
interface Walked {
  marks: Uint8Array;
  beyond: Set<string>;
}

/**
 * What is reachable from `starts` through parents, by row: a set of hashes
 * would have to look up every one several times. `exclude` stops the walk (its
 * commits are neither marked nor walked through).
 */
function walk(starts: readonly string[], commits: readonly Commit[], rows: ReadonlyMap<string, number>, exclude?: Walked): Walked {
  const marks = new Uint8Array(commits.length);
  const beyond = new Set<string>();
  const todo: number[] = [];
  const visit = (hash: string) => {
    const row = rows.get(hash);
    if (row === undefined) {
      if (!exclude?.beyond.has(hash)) beyond.add(hash);
    } else if (!marks[row] && !exclude?.marks[row]) {
      marks[row] = 1;
      todo.push(row);
    }
  };
  for (const hash of starts) visit(hash);
  while (todo.length > 0) {
    for (const parent of commits[todo.pop()!].parents) visit(parent);
  }
  return { marks, beyond };
}

/** The hashes that were walked, but for those in `except`. */
function hashesOf({ marks, beyond }: Walked, commits: readonly Commit[], except?: Walked): Set<string> {
  const hashes = new Set<string>();
  for (let row = 0; row < marks.length; row++) {
    if (marks[row] && !except?.marks[row]) hashes.add(commits[row].hash);
  }
  for (const hash of beyond) if (!except?.beyond.has(hash)) hashes.add(hash);
  return hashes;
}

/**
 * Computes the current-branch sets over the commits as drawn (including ones
 * hidden by Simplify/folds, #95). At most three walks; the upstream walks run
 * only when the branch is ahead or behind. `rows`: the row of each commit.
 */
export function computeBranchSets(commits: readonly Commit[], current: LocalBranch | null | undefined, rows = rowsByHash(commits)): BranchSets {
  const sets: BranchSets = { currentBranchCommits: new Set(), currentBranchLocalOnly: new Set(), currentBranchRemoteAhead: new Set() };
  if (commits.length === 0) return sets;

  const headCommit = commits.find(c => c.refs.some(r => r.type === 'head'));
  const ours = walk(headCommit ? [headCommit.hash] : [], commits, rows);
  sets.currentBranchCommits = hashesOf(ours, commits);

  if (current?.upstream) {
    // Compare whole names: splitting the upstream at its first '/' would
    // misread a remote whose name contains one (`my/fork/main`).
    const upstream = current.upstream;
    const remoteTip = commits.find(c => c.refs.some(r => r.type === 'remote-branch' && remoteBranchName(r) === upstream));
    if (remoteTip) {
      if (current.ahead > 0) sets.currentBranchLocalOnly = hashesOf(ours, commits, walk([remoteTip.hash], commits, rows));
      if (current.behind > 0) sets.currentBranchRemoteAhead = hashesOf(walk([remoteTip.hash], commits, rows, ours), commits);
    }
  }
  return sets;
}

/** The drawn commits that some remote branch has. */
export function commitsOnRemotes(commits: readonly Commit[], rows = rowsByHash(commits)): Set<string> {
  const tips = commits.filter(c => c.refs.some(r => r.type === 'remote-branch')).map(c => c.hash);
  return hashesOf(walk(tips, commits, rows), commits);
}

/** Marks the rows of a commit and of all that is on top of it: a ref there has
 *  the commit. The children of a row are a chain of links from `newest`. */
function rowsAbove(hash: string, commits: readonly Commit[], rows: ReadonlyMap<string, number>): Uint8Array {
  const newest = new Int32Array(commits.length).fill(-1);
  const childOf: number[] = [];
  const nextLink: number[] = [];
  for (let row = 0; row < commits.length; row++) {
    for (const hash of commits[row].parents) {
      const parent = rows.get(hash);
      if (parent === undefined) continue;
      childOf.push(row);
      nextLink.push(newest[parent]);
      newest[parent] = childOf.length - 1;
    }
  }
  const above = new Uint8Array(commits.length);
  const todo: number[] = [];
  const mark = (row: number) => {
    if (above[row]) return;
    above[row] = 1;
    todo.push(row);
    // A commit can be listed twice; its children are those of its last row.
    const last = rows.get(commits[row].hash);
    if (last !== undefined && last !== row) mark(last);
  };
  const start = rows.get(hash);
  if (start !== undefined) mark(start);
  while (todo.length > 0) {
    for (let link = newest[todo.pop()!]; link >= 0; link = nextLink[link]) mark(childOf[link]);
  }
  return above;
}

/**
 * The local branches of `branches` that have `hash` without having pushed it:
 * it is not on their upstream or, for one without, not on any remote. Goes by
 * the drawn commits, in their order.
 */
export function branchesToPush(
  hash: string, commits: readonly Commit[], branches: readonly BranchInfo[], rows = rowsByHash(commits),
): string[] {
  const above = rowsAbove(hash, commits, rows);
  const locals: string[] = [];
  const onRemotes = new Set<string>();
  for (let row = 0; row < commits.length; row++) {
    if (!above[row]) continue;
    for (const r of commits[row].refs) {
      if (r.type === 'branch' || r.type === 'head') locals.push(r.name);
      else if (r.type === 'remote-branch') onRemotes.add(remoteBranchName(r));
    }
  }
  const byName = new Map(branches.filter(isLocalBranch).map(b => [b.name, b]));
  return locals.filter(name => {
    const branch = byName.get(name);
    if (!branch) return false;
    if (branch.upstream && !branch.upstreamGone && !branch.upstreamIsLocal) return branch.ahead > 0 && !onRemotes.has(branch.upstream);
    return onRemotes.size === 0;
  });
}

/**
 * `computeBranchSets`, kept while the drawn commits are the same ones. A
 * refresh after a file was saved makes a new array whose commits differ only in
 * the "Uncommitted changes" row, and the walks cost too much to repeat for it.
 */
export function createBranchSetsCache() {
  let cached: { key: string; value: BranchSets } | null = null;
  return (commits: readonly Commit[], current: LocalBranch | null | undefined, headHash: string | null, hiddenCount: number, rows?: ReadonlyMap<string, number>): BranchSets => {
    if (commits.length === 0) return computeBranchSets(commits, null);
    // HEAD's hash is part of the key: with a dirty tree the first row is always
    // UNCOMMITTED, so an amend (same length, same ends, same ahead count) would
    // otherwise reuse the sets from before it and dim the new HEAD commit.
    const key = `${commits.length}|${hiddenCount}|${headHash ?? ''}|${commits[0].hash}|${commits[commits.length - 1].hash}|${current?.name ?? ''}|${current?.upstream ?? ''}|${current?.ahead ?? 0}|${current?.behind ?? 0}`;
    if (cached?.key !== key) cached = { key, value: computeBranchSets(commits, current, rows) };
    return cached.value;
  };
}
