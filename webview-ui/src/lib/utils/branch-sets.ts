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
