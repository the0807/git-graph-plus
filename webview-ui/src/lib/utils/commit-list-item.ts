import { commitStore } from '../stores/commits.svelte';
import type { CommitListItem } from '../../components/common/CommitList.svelte';

/**
 * The CommitList row for a loaded commit, looked up by full or abbreviated
 * hash. Null when the ref is not a loaded commit (a branch name, a typed
 * start point, a commit outside the loaded range): callers then show no row.
 */
export function commitListItem(ref: string): CommitListItem | null {
  if (!/^[0-9a-f]{7,40}$/i.test(ref)) return null;
  const lower = ref.toLowerCase();
  const commit = commitStore.getCommit(lower)
    ?? (lower.length < 40 ? commitStore.commits.find(c => c.hash.startsWith(lower)) : undefined);
  if (!commit) return null;
  return {
    hash: commit.hash,
    abbreviatedHash: commit.abbreviatedHash,
    subject: commit.subject,
    author: commit.author.name,
    date: commit.author.date,
  };
}
