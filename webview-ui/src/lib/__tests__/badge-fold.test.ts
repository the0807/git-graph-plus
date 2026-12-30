import { describe, expect, it } from 'vitest';
import { badgeKind, foldBadges, groupBadges, type BadgeKind } from '../badge-fold';
import type { Ref } from '../types';

const KINDS: BadgeKind[] = ['branch', 'branch', 'remote', 'tag', 'tag'];
/** Five badges of 100px, which with their gaps take 525. */
const row = (title: number, first = 100, beside = 0) => ({ badges: [first, 100, 100, 100, 100], title, beside, request: 0 });

describe('foldBadges', () => {
  it('shows them all while the title has room, also beyond half of the column', () => {
    expect(foldBadges(row(400), KINDS, 1050)).toEqual({ shown: 5, firstWidth: null });
    // A short title leaves them more than half.
    expect(foldBadges(row(50), KINDS, 600)).toEqual({ shown: 5, firstWidth: null });
    expect(foldBadges(row(50, 100, 60), KINDS, 600).shown).toBeLessThan(5);
  });

  it('folds from the last, fewer the wider the column is', () => {
    const shown = [1000, 800, 700, 500, 300].map(room => foldBadges(row(900), KINDS, room).shown);
    expect(shown).toEqual([4, 3, 2, 1, 1]);
  });

  it('cuts the first name only once the others are folded, and never to nothing', () => {
    expect(foldBadges(row(900, 400), KINDS, 1000)).toEqual({ shown: 1, firstWidth: 330 });
    expect(foldBadges(row(900, 400), KINDS, 320)).toEqual({ shown: 1, firstWidth: 135 });
    // Too short to cut.
    expect(foldBadges(row(900), KINDS, 300)).toEqual({ shown: 1, firstWidth: null });
    // Further where the counts would leave the column.
    expect(foldBadges(row(900, 400), KINDS, 270)).toEqual({ shown: 1, firstWidth: 100 });
    expect(foldBadges(row(900), KINDS, 100)).toEqual({ shown: 1, firstWidth: 60 });
    expect(foldBadges({ badges: [400], title: 900, beside: 0, request: 0 }, ['branch'], 600)).toEqual({ shown: 1, firstWidth: 295 });
  });

  it('cuts the name, not the icon of a pull request after it', () => {
    expect(foldBadges({ ...row(900, 400), request: 25 }, KINDS, 320).firstWidth).toBe(150);
    expect(foldBadges({ ...row(900, 400), request: 25 }, KINDS, 100).firstWidth).toBe(85);
  });

  it('leaves them alone where nothing can be measured', () => {
    expect(foldBadges(row(900), KINDS, 0)).toEqual({ shown: 5, firstWidth: null });
    expect(foldBadges({ badges: [], title: 0, beside: 0, request: 0 }, [], 500)).toEqual({ shown: 0, firstWidth: null });
  });
});

it('tells the kinds apart, and groups by them in order', () => {
  const refs: Ref[] = [
    { type: 'head', name: 'main' }, { type: 'branch', name: 'dev' }, { type: 'branch', name: 'wt' },
    { type: 'remote-branch', name: 'dev', remote: 'origin' }, { type: 'tag', name: 'v1' }, { type: 'stash', name: 'stash@{0}' }, { type: 'tag', name: 'v2' },
  ];
  const kindOf = (ref: Ref) => badgeKind(ref, ref.name === 'wt' ? 'worktree' : null);
  expect(groupBadges(refs.map(ref => ({ ref, cloud: null })), kindOf).map(({ kind, badges }) => [kind, badges.map(b => b.ref.name)])).toEqual([
    ['branch', ['main', 'dev']], ['worktree', ['wt']], ['remote', ['dev']], ['tag', ['v1', 'v2']], ['stash', ['stash@{0}']],
  ]);
});
