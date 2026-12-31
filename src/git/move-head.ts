import { findCurrentBranch, findLocalBranch } from './branch-kind';
import { fullRefOf, headRef } from './ref-names';
import type { BranchInfo, Commit, HeadInfo, Ref } from './types';
import { UNCOMMITTED_HASH } from './uncommitted';

/** `refs` with the branch `name` that is no longer HEAD, in the place git gives
 *  it: `%D` lists refs from the last name to the first. */
function withBranch(refs: Ref[], name: string): Ref[] {
  const full = headRef(name);
  const at = refs.findIndex(ref => fullRefOf(ref) < full);
  const before = at < 0 ? refs.length : at;
  return [...refs.slice(0, before), { type: 'branch', name }, ...refs.slice(before)];
}

/**
 * A loaded log as it is once HEAD went from one local branch to `branch`, which
 * moves no commit: what git would say, without asking it. Null when that can't
 * be told from the log: HEAD was or gets detached, `branch` isn't loaded, or
 * there are uncommitted changes, whose row hangs on HEAD.
 */
export function moveHead(
  commits: Commit[], branches: BranchInfo[], branch: string,
): { commits: Commit[]; branches: BranchInfo[]; head: HeadInfo } | null {
  const from = findCurrentBranch(branches);
  const to = findLocalBranch(branches, branch);
  if (!from || !to || from === to || commits.some(c => c.hash === UNCOMMITTED_HASH)) return null;
  const isTarget = (ref: Ref) => ref.type === 'branch' && ref.name === to.name;
  const target = commits.find(c => c.refs.some(isTarget));
  if (!target) return null;
  return {
    commits: commits.map((commit) => {
      let { refs } = commit;
      if (refs.some(r => r.type === 'head')) refs = withBranch(refs.filter(r => r.type !== 'head'), from.name);
      if (commit === target) refs = [{ type: 'head', name: to.name }, ...refs.filter(r => !isTarget(r))];
      return refs === commit.refs ? commit : { ...commit, refs };
    }),
    branches: branches.map(b => (b === from || b === to ? { ...b, current: b === to } : b)),
    head: { detached: false, hash: target.hash },
  };
}
