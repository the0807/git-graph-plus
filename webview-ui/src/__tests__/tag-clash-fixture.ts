import type { TagClash, TagCommit } from '../../../src/git/types';

export const tagCommit = (hash: string, day: number, committedDay = day): TagCommit =>
  ({ hash, subject: `subject ${hash}`, author: 'Ann', authorEmail: 'ann@example.com', authorDate: `2026-01-0${day}T00:00:00Z`, committerDate: `2026-01-0${committedDay}T00:00:00Z` });

/** A tag that is on commit `<name>-l` here, and on another one per remote. */
export const tagClash = (name: string, ...remotes: string[]): TagClash => ({
  name,
  local: { oid: `${name}-l`, commit: tagCommit(`${name}-l`, 1) },
  remotes: remotes.map((remote, i) => ({ remote, oid: `${name}-${remote}`, commit: tagCommit(`${name}-${remote}`, i + 2) })),
});
