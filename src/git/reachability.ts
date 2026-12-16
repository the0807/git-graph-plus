import type { Commit } from './types';
import { UNCOMMITTED_HASH } from './uncommitted';

/**
 * Flags commits that no branch, remote branch, tag, HEAD or stash reaches
 * (`unreachable: true`), e.g. the pre-rebase copies pulled into the graph from
 * the reflog (issue #64).
 *
 * Works on the loaded window alone: `git log` never prints a parent before all
 * of its children (under every sort order the graph uses), so walking the list
 * once from the top and handing reachability down to parents is exact for the
 * commits that are loaded.
 */
export function markUnreachable(commits: Commit[]): void {
  const reachable = new Set<string>();
  for (const commit of commits) {
    if (commit.hash === UNCOMMITTED_HASH) continue;
    if (commit.refs.length > 0) reachable.add(commit.hash);
    if (reachable.has(commit.hash)) {
      for (const p of commit.parents) reachable.add(p);
    } else {
      commit.unreachable = true;
    }
  }
}
