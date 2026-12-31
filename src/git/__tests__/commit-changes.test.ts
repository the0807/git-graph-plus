import { describe, expect, it } from 'vitest';
import { applyChanges, commitChanges } from '../commit-changes';
import type { Commit } from '../types';
import { EVERY_FIELD } from './every-field';

const commit = (hash: string, change: Partial<Commit> = {}): Commit => ({
  ...structuredClone(EVERY_FIELD), unreachable: false, uncommitted: undefined, refs: [], hash, abbreviatedHash: hash, parents: [`${hash}0`], ...change,
});
const list = (...hashes: string[]) => hashes.map(hash => commit(hash));

/** What arrives, and the number of commits that were sent for it. */
function send(before: Commit[], after: Commit[]) {
  const changes = JSON.parse(JSON.stringify(commitChanges(before, after))) as ReturnType<typeof commitChanges>;
  expect(applyChanges(before, changes)).toEqual(after.map(({ unreachable, uncommitted, ...c }) => ({ ...c, ...(unreachable && { unreachable }), ...(uncommitted && { uncommitted }) })));
  return changes.added.subjects.length;
}
const plain = (commits: Commit[]) => commits.map(({ unreachable: _u, uncommitted: _c, ...c }) => c);

describe('commitChanges', () => {
  it('sends only what the other side doesn\'t have', () => {
    const before = plain(list('a', 'b', 'c', 'd', 'e'));
    expect(send(before, structuredClone(before))).toBe(0);
    expect(send(before, plain(list('n', 'a', 'b', 'c', 'd', 'e')))).toBe(1);
    expect(send(before, plain(list('a', 'b', 'c', 'd', 'e', 'f', 'g')))).toBe(2);
    expect(send(before, plain(list('a', 'd', 'e')))).toBe(0);
    expect(send(before, plain(list('e', 'x', 'a', 'y', 'z', 'b')))).toBe(3);
    expect(send(before, plain(list('a', 'a', 'b')))).toBe(0);
    expect(send(before, [])).toBe(0);
    expect(send([], before)).toBe(5);
    expect(commitChanges(before, before).runs).toEqual([0, 5]);
  });

  it('sends a commit again when any of its fields changed', () => {
    const others: Commit = {
      hash: 'other', abbreviatedHash: 'cc', subject: 'other', body: '', parents: ['a'.repeat(40), 'other'], refs: [EVERY_FIELD.refs[0]],
      author: { ...EVERY_FIELD.author, email: 'other' }, committer: { ...EVERY_FIELD.committer, date: 'other' },
      uncommitted: { ...EVERY_FIELD.uncommitted, total: 4 },
    };
    expect(send([EVERY_FIELD], [structuredClone(EVERY_FIELD)])).toBe(0);
    for (const field of Object.keys(EVERY_FIELD) as Array<keyof Commit>) {
      expect(send([EVERY_FIELD], [{ ...EVERY_FIELD, [field]: others[field] }]), field).toBe(1);
    }
  });

  it('gives back any list from any other', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let before: Commit[] = [];
    for (let i = 0; i < 200; i++) {
      const after = plain(Array.from({ length: random(30) }, () => commit(`h${random(40)}`, random(5) === 0 ? { subject: `s${random(3)}` } : {})));
      send(before, after);
      before = after;
    }
  });
});
