import { remoteBranchName } from './ref-badge';
import type { Commit } from './types';

/** One commit's searchable text, lowercased once per loaded log. */
export interface SearchHaystack {
  hash: string;
  text: string;
}

/**
 * The text the graph search matches against, per commit: subject, body,
 * author, hashes and branch/tag names (`HEAD` on the checked-out commit).
 * Built once per commit list, so typing only scans these strings.
 */
export function buildSearchHaystacks(commits: readonly Commit[]): SearchHaystack[] {
  return commits.map(commit => ({
    hash: commit.hash,
    text: [
      commit.subject,
      commit.body,
      commit.author.name,
      commit.author.email,
      commit.hash,
      commit.abbreviatedHash,
      ...commit.refs
        .filter(r => r.type === 'branch' || r.type === 'remote-branch' || r.type === 'tag')
        .flatMap(r => r.type === 'remote-branch' && r.remote ? [r.name, remoteBranchName(r)] : [r.name]),
      ...(commit.refs.some(r => r.type === 'head') ? ['HEAD'] : []),
    ].join(' ').toLowerCase(),
  }));
}

/** Hashes of the commits whose text contains `query` (case-insensitive), in graph order. */
export function matchSearch(haystacks: readonly SearchHaystack[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return haystacks.filter(h => h.text.includes(q)).map(h => h.hash);
}

/**
 * Where the current result is after the same search ran again over a new
 * commit list (a refresh, Load more): its new index, or -1 when it no longer
 * matches, so the next step starts from the first result.
 */
export function carryCurrentResult(previous: readonly string[], previousIndex: number, matched: readonly string[]): number {
  const current = previous[previousIndex];
  return current === undefined ? -1 : matched.indexOf(current);
}
