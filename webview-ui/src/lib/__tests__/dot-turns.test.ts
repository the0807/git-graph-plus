import { describe, expect, it } from 'vitest';
import { DOT_TURNS_MS, dotTurns, headBranch } from '../dot-turns';
import type { Commit, Ref } from '../types';

/** Rows by a letter each: `o` has a dot that goes, `O` one out of view, `-` none. */
const turns = (rows: string) => [...dotTurns([...rows].map((row, i) => ({ hash: `${i}`, dotGoes: row !== '-', inView: row !== 'O' }))).values()];

describe('dotTurns', () => {
  it('goes from what is below the lowest dot up, one after another', () => {
    expect(turns('-ooo-')).toEqual([220, 220, 147, 73, 0]);
    expect(turns('oo-')).toEqual([220, 110, 0]);
    expect(turns('o-o-')).toEqual([220, 147, 73, 0]);
  });

  it('takes as long for many dots, shared by those in view', () => {
    const many = turns('O'.repeat(50) + 'o'.repeat(30) + 'O'.repeat(50));
    expect([many[0], many[50], many[79], many[129]]).toEqual([DOT_TURNS_MS, DOT_TURNS_MS, 7, 0]);
  });

  it('is over sooner with a single dot, and has no turns without one in view', () => {
    expect(turns('-o-')).toEqual([110, 110, 0]);
    expect([turns('---'), turns('OO'), turns('')]).toEqual([[], [], []]);
  });
});

it('headBranch reads the current branch from the badges', () => {
  const commit = (...refs: Ref[]) => ({ refs }) as Commit;
  expect(headBranch([commit({ type: 'branch', name: 'a' }), commit({ type: 'branch', name: 'b' }, { type: 'head', name: 'main' })])).toBe('main');
  expect(headBranch([commit()])).toBeUndefined();
});
