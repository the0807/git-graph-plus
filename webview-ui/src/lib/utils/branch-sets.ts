import { remoteBranchName } from '../ref-badge';
import type { BranchInfo, Commit } from '../types';

/** Which drawn commits belong to the current branch and how they relate to its upstream. */
export type BranchSets = {
  /** Reachable from HEAD. */
  currentBranchCommits: Set<string>;
  /** On the current branch but not on its upstream (not pushed yet). */
  currentBranchLocalOnly: Set<string>;
  /** On the upstream but not on the current branch (not pulled yet). */
  currentBranchRemoteAhead: Set<string>;
};

/**
 * Hashes reachable from `start` through parents, within the drawn commits.
 * `exclude` stops the walk (its commits are neither added nor walked through).
 */
function reachable(
  start: string,
  commits: readonly Commit[],
  hashIndex: Map<string, number>,
  exclude?: Set<string>,
): Set<string> {
  const seen = new Set<string>();
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const hash = queue[head];
    if (seen.has(hash) || exclude?.has(hash)) continue;
    seen.add(hash);
    const idx = hashIndex.get(hash);
    if (idx === undefined) continue;
    for (const parent of commits[idx].parents) {
      if (!seen.has(parent)) queue.push(parent);
    }
  }
  return seen;
}

/**
 * Computes the current-branch sets over the commits as drawn (including ones
 * hidden by Simplify/folds, #95). One hash index, at most three walks; the
 * upstream walks run only when the branch is ahead or behind.
 */
export function computeBranchSets(commits: readonly Commit[], current: BranchInfo | null | undefined): BranchSets {
  const currentBranchLocalOnly = new Set<string>();
  const currentBranchRemoteAhead = new Set<string>();
  if (commits.length === 0) {
    return { currentBranchCommits: new Set(), currentBranchLocalOnly, currentBranchRemoteAhead };
  }

  const hashIndex = new Map<string, number>();
  for (let i = 0; i < commits.length; i++) hashIndex.set(commits[i].hash, i);

  const headCommit = commits.find(c => c.refs.some(r => r.type === 'head'));
  const currentBranchCommits = headCommit ? reachable(headCommit.hash, commits, hashIndex) : new Set<string>();

  if (current?.upstream) {
    // Compare whole names: splitting the upstream at its first '/' would
    // misread a remote whose name contains one (`my/fork/main`).
    const upstream = current.upstream;
    const remoteTip = commits.find(c => c.refs.some(r => r.type === 'remote-branch' && remoteBranchName(r) === upstream));
    if (remoteTip) {
      if (current.ahead > 0) {
        const upstreamReachable = reachable(remoteTip.hash, commits, hashIndex);
        for (const hash of currentBranchCommits) {
          if (!upstreamReachable.has(hash)) currentBranchLocalOnly.add(hash);
        }
      }
      if (current.behind > 0) {
        for (const hash of reachable(remoteTip.hash, commits, hashIndex, currentBranchCommits)) {
          currentBranchRemoteAhead.add(hash);
        }
      }
    }
  }

  return { currentBranchCommits, currentBranchLocalOnly, currentBranchRemoteAhead };
}

/** The sets for a list of single commits, of which `onHead` are on the current
 *  branch. How they relate to its upstream isn't known. */
export function listedBranchSets(onHead: readonly string[]): BranchSets {
  return { currentBranchCommits: new Set(onHead), currentBranchLocalOnly: new Set(), currentBranchRemoteAhead: new Set() };
}

/**
 * `computeBranchSets`, kept while the drawn commits are the same ones. A
 * refresh after a file was saved makes a new array whose commits differ only in
 * the "Uncommitted changes" row, and the walks cost too much to repeat for it.
 */
export function createBranchSetsCache() {
  let cached: { key: string; value: BranchSets } | null = null;
  return (commits: readonly Commit[], current: BranchInfo | null | undefined, headHash: string | null, hiddenCount: number): BranchSets => {
    if (commits.length === 0) return computeBranchSets(commits, null);
    // HEAD's hash is part of the key: with a dirty tree the first row is always
    // UNCOMMITTED, so an amend (same length, same ends, same ahead count) would
    // otherwise reuse the sets from before it and dim the new HEAD commit.
    const key = `${commits.length}|${hiddenCount}|${headHash ?? ''}|${commits[0].hash}|${commits[commits.length - 1].hash}|${current?.name ?? ''}|${current?.upstream ?? ''}|${current?.ahead ?? 0}|${current?.behind ?? 0}`;
    if (cached?.key !== key) cached = { key, value: computeBranchSets(commits, current) };
    return cached.value;
  };
}
