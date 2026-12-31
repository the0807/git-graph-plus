import { describe, expect, it } from 'vitest';
import { packCommits, unpackCommits } from '../commit-columns';
import type { Commit } from '../types';
import { worktreeRows } from '../worktree-rows';
import { EVERY_FIELD } from './every-field';

const overTheWire = (commits: Commit[]) => unpackCommits(JSON.parse(JSON.stringify(packCommits(commits))));

describe('packCommits', () => {
  const person = { name: 'A', email: 'a@example.com', date: '2026-01-01T00:00:00Z' };
  const plain = (hash: string, parents: string[]): Commit =>
    ({ hash, abbreviatedHash: hash.slice(0, 7), author: person, committer: person, subject: hash, body: '', parents, refs: [] });

  it('gives back every field of every commit', () => {
    const [a, b] = ['a'.repeat(40), 'b'.repeat(40)];
    const commits = [EVERY_FIELD, plain(b, [a]), plain(a, [])];
    expect(overTheWire(commits)).toEqual(commits);
  });

  it('gives back the rows that are no commits, and none', () => {
    const [row] = worktreeRows([{
      worktree: { path: '/tmp/a folder', hash: 'a', branch: 'x', isMain: false, isBare: false },
      changes: { files: [{ path: 'f', status: 'M' }] },
    } as unknown as Parameters<typeof worktreeRows>[0][number]]);
    const stash = { ...plain('5'.repeat(40), ['gone']), abbreviatedHash: '' };
    for (const commits of [[row, stash], [row], []]) expect(overTheWire(commits)).toEqual(commits);
  });

  it('gives back a commit that is listed twice, and people of the same name', () => {
    const twice = plain('a'.repeat(40), []);
    const other = { ...plain('b'.repeat(40), [twice.hash]), author: { ...person, email: 'other@example.com' } };
    const commits = [twice, other, twice];
    expect(overTheWire(commits)).toEqual(commits);
  });
});
