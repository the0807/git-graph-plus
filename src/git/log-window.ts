import { isPinnedRow } from './commit-filter';
import { UNCOMMITTED_HASH } from './uncommitted';
import type { Commit } from './types';

/**
 * Cuts a `log()` result, fetched with `limit + 1` so a further page can be
 * detected, down to `limit` commits. Only real commits count: the
 * Uncommitted row and stash rows ride along, so counting them both hid real
 * commits at the bottom and offered "load more" with nothing left. A stash
 * row whose base commit is cut goes too, rather than float unattached (#52).
 */
export function windowLog(fetched: readonly Commit[], limit: number): { commits: Commit[]; hasMore: boolean } {
  const kept: Commit[] = [];
  const keptReal = new Set<string>();
  let real = 0;
  for (const commit of fetched) {
    if (isPinnedRow(commit)) { kept.push(commit); continue; }
    if (real < limit) { kept.push(commit); keptReal.add(commit.hash); }
    real++;
  }
  const commits = kept.filter(c => c.hash === UNCOMMITTED_HASH || !isPinnedRow(c) || keptReal.has(c.parents[0]));
  return { commits, hasMore: real > limit };
}
