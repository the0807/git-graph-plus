import { commitStore } from '../stores/commits.svelte';
import type { CommitListItem } from '../../components/common/CommitList.svelte';
import type { Commit } from '../types';
import { isCommitHash } from './git-ref';
import { isFullHash } from '../../../../src/git/commit-hash';

/** The CommitList row for a commit. */
export function toCommitListItem(commit: Commit): CommitListItem {
  return {
    hash: commit.hash,
    abbreviatedHash: commit.abbreviatedHash,
    subject: commit.subject,
    author: commit.author.name,
    authorEmail: commit.author.email,
    date: commit.author.date,
  };
}

/**
 * The CommitList row for a loaded commit, looked up by full or abbreviated
 * hash. Null when the ref is not a loaded commit (a branch name, a typed
 * start point, a commit outside the loaded range): callers then show no row.
 */
export function commitListItem(ref: string): CommitListItem | null {
  if (!isCommitHash(ref)) return null;
  const lower = ref.toLowerCase();
  const commit = commitStore.getCommit(lower)
    ?? (!isFullHash(lower) ? commitStore.commits.find(c => c.hash.startsWith(lower)) : undefined);
  return commit ? toCommitListItem(commit) : null;
}
