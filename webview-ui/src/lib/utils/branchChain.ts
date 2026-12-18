import type { Commit } from '../types';

/**
 * Given the head (newest) commit of a contiguous first-parent chain, return the
 * names of local branches whose first-parent history reaches that head.
 *
 * Walks `parents[0]` from each branch tip through `commitsByHash`. Limited to
 * loaded commits — a tip or head outside the loaded range yields no match for
 * that branch, consistent with the graph's other client-side derivations.
 */
export function chainBranches(
  chainHeadHash: string,
  commitsByHash: ReadonlyMap<string, Commit>,
  localBranchTips: Array<{ name: string; hash: string }>,
): string[] {
  // Whether each walked commit's first-parent history reaches the head, shared
  // across branches: a walk stops at a commit an earlier one already settled,
  // so all the branches together walk each commit once.
  const reaches = new Map<string, boolean>();
  const result: string[] = [];
  for (const branch of localBranchTips) {
    const walked: string[] = [];
    let current: string | undefined = branch.hash;
    let found = false;
    while (current) {
      if (current === chainHeadHash) { found = true; break; }
      const known = reaches.get(current);
      if (known !== undefined) { found = known; break; }
      walked.push(current);
      // Marked "no" until the walk settles it, so bad data with a cycle stops
      // at the known entry instead of looping.
      reaches.set(current, false);
      const commit = commitsByHash.get(current);
      if (!commit) break;
      current = commit.parents[0];
    }
    for (const hash of walked) reaches.set(hash, found);
    if (found) result.push(branch.name);
  }
  return result;
}
