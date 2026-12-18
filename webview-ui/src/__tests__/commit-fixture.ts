import type { Commit } from '../lib/types';

/** A commit for a test: `hash` plus whatever `over` sets, the rest empty. */
export function makeCommit(hash: string, over: Partial<Commit> = {}): Commit {
  return {
    hash,
    abbreviatedHash: hash.slice(0, 7),
    subject: 's',
    body: '',
    parents: [],
    refs: [],
    author: { name: '', email: '', date: '' },
    committer: { name: '', email: '', date: '' },
    ...over,
  };
}
