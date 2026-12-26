import { fullRefOf } from './ref-names';
import type { Commit } from './types';
import { UNCOMMITTED_HASH } from './uncommitted';

/** A pinned branch as a full ref, and the local or remote branch it is paired
 *  with (see branchPairs), if any. */
export type PinnedBranch = readonly [ref: string, pair?: string];

export interface PinnedLanes {
  /** The commit each lane starts at, leftmost lane first. */
  starts: string[];
  /** The commits to mark as pinned: one per pinned branch, or two where its
   *  pair has a lane of its own. */
  marked: Set<string>;
}

/**
 * The lanes of the pinned branches. A branch and its
 * pair share a lane, which starts at the one that is ahead; where they
 * diverged, the pair gets the next lane. A branch none of the commits has gets
 * no lane, nor does one whose tip an earlier lane already goes through: it
 * would be an empty column.
 */
export function pinnedLanes(commits: readonly Commit[], pinned: readonly PinnedBranch[]): PinnedLanes {
  const starts: string[] = [];
  const marked = new Set<string>();
  if (pinned.length === 0) return { starts, marked };
  const wanted = new Set(pinned.flat());
  const tips = new Map<string | undefined, string>();
  const firstParent = new Map<string, string | undefined>();
  for (const commit of commits) {
    firstParent.set(commit.hash, commit.parents[0]);
    for (const ref of commit.refs) {
      if (ref.type === 'tag' || ref.type === 'stash') continue;
      const name = fullRefOf(ref);
      if (wanted.has(name)) tips.set(name, commit.hash);
    }
  }
  // The uncommitted changes go on top of the branch they are made on.
  const uncommitted = commits[0]?.hash === UNCOMMITTED_HASH ? commits[0] : null;

  const isBelow = (hash: string, tip: string): boolean => {
    for (let at: string | undefined = tip; at !== undefined; at = firstParent.get(at)) {
      if (at === hash) return true;
    }
    return false;
  };

  const taken = new Set<string>();
  const addLane = (tip: string | undefined) => {
    if (tip === undefined || taken.has(tip)) return;
    marked.add(tip);
    starts.push(uncommitted?.parents[0] === tip ? uncommitted.hash : tip);
    // Below a taken commit the rest is taken too, so each is visited once.
    for (let hash: string | undefined = tip; hash !== undefined && !taken.has(hash); hash = firstParent.get(hash)) {
      taken.add(hash);
    }
  };
  for (const [ref, pair] of pinned) {
    const tip = tips.get(ref);
    const pairTip = pair === undefined ? undefined : tips.get(pair);
    const pairLeads = pairTip !== undefined && (tip === undefined || isBelow(tip, pairTip));
    const [lead, other] = pairLeads ? [pairTip, tip] : [tip, pairTip];
    // Also when it lies on an earlier lane and gets none itself.
    if (lead !== undefined) marked.add(lead);
    addLane(lead);
    addLane(other);
  }
  return { starts, marked };
}
