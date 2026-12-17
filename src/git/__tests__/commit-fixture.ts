import type { Commit, Ref } from '../types';

/** A commit for graph and log tests: its subject is its hash, and only the
 *  parents and refs vary. */
export function commit(hash: string, parents: string[] = [], refs: Ref[] = []): Commit {
  const person = { name: 'T', email: 't@t', date: '2024-01-01' };
  return {
    hash,
    abbreviatedHash: hash.substring(0, 7),
    author: person,
    committer: person,
    subject: hash,
    body: '',
    parents,
    refs,
  };
}
