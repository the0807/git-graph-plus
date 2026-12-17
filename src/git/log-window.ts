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

/**
 * A loaded log with its Uncommitted row replaced by `row` (null: none). A
 * working-tree edit can't move any commit or ref, only this row, so a save
 * swaps it in instead of re-running `git log` over the loaded window.
 * `change` says what the webview needs: nothing, just the new row (same
 * layout), or the whole log (the row appeared or went away).
 */
export function swapUncommittedRow(
  commits: Commit[],
  row: Commit | null,
): { change: 'none' } | { change: 'row'; commits: Commit[]; row: Commit } | { change: 'log'; commits: Commit[] } {
  const old = commits[0]?.hash === UNCOMMITTED_HASH ? commits[0] : null;
  if (!old && !row) return { change: 'none' };
  const real = old ? commits.slice(1) : commits;
  if (old && row) {
    return old.subject === row.subject
      && old.uncommitted?.staged === row.uncommitted?.staged
      && old.uncommitted?.unstaged === row.uncommitted?.unstaged
      ? { change: 'none' }
      : { change: 'row', commits: [row, ...real], row };
  }
  return { change: 'log', commits: row ? [row, ...real] : real };
}
