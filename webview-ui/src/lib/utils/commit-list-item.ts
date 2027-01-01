import { commitStore } from '../stores/commits.svelte';
import { dateFormatStore } from '../stores/date-format.svelte';
import type { Commit } from '../types';
import { isCommitHash } from './git-ref';
import { shortHash } from './hash-abbrev.svelte';
import { isFullHash } from '../../../../src/git/commit-hash';

/** One row of a CommitList. */
export interface CommitListItem {
  hash: string;
  abbreviatedHash: string;
  subject: string;
  author?: string;
  authorEmail?: string;
  /** ISO string; shown per the user's date settings. */
  date?: string;
}

/** The CommitList row for a commit. */
export function toCommitListItem(commit: Commit): CommitListItem {
  return {
    hash: commit.hash,
    abbreviatedHash: commit.abbreviatedHash,
    subject: commit.subject,
    author: commit.author.name,
    authorEmail: commit.author.email,
    date: dateFormatStore.commitDate(commit),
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

/** The CommitList row for a commit the modal acts on by full hash: the loaded
 *  commit's row, or just the hash when it isn't loaded. */
export function commitRow(hash: string): CommitListItem {
  return commitListItem(hash) ?? { hash, abbreviatedHash: shortHash(hash), subject: '' };
}
