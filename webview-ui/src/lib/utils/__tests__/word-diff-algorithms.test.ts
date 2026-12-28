import { describe, it, expect } from 'vitest';
import { createWordDiffBudget, myersDiff } from '../word-diff-algorithms';
import { CharSequence } from '../word-diff-sequence';

/** The fewest characters to delete and insert, from the textbook LCS table. */
function editDistance(a: readonly number[], b: readonly number[]): number {
  let above = new Array<number>(b.length + 1).fill(0);
  for (const c of a) {
    const row = [0];
    for (let j = 1; j <= b.length; j++) row.push(c === b[j - 1] ? above[j - 1] + 1 : Math.max(above[j], row[j - 1]));
    above = row;
  }
  return a.length + b.length - 2 * above[b.length];
}

/** Repeatable text over few letters, so that runs of equal characters are common. */
function text(seed: number, length: number): string {
  let state = seed;
  let out = '';
  for (let i = 0; i < length; i++) {
    state = (state * 1103515245 + 12345) % 2147483648;
    out += 'abcd'[(state >> 16) & 3];
  }
  return out;
}

describe('myersDiff', () => {
  const cases: Array<[string, string]> = [
    ['same', 'same'],
    ['abc', 'xyz'],
    ['a', text(1, 60)],
    [text(2, 60), 'a'],
    ['prefix one', 'prefix two'],
    ['one suffix', 'two suffix'],
  ];
  for (let seed = 1; seed <= 40; seed++) cases.push([text(seed, 20 + seed * 3), text(seed + 100, 140 - seed * 3)]);

  it.each(cases)('leaves only equal text out, with the fewest changes: %s / %s', (oldText, newText) => {
    const a = new CharSequence([oldText]);
    const b = new CharSequence([newText]);
    const diffs = myersDiff(a, b, createWordDiffBudget())!;
    let at1 = 0;
    let at2 = 0;
    let changed = 0;
    for (const { seq1Range, seq2Range } of diffs) {
      expect(a.elements.slice(at1, seq1Range.start)).toEqual(b.elements.slice(at2, seq2Range.start));
      changed += seq1Range.length + seq2Range.length;
      at1 = seq1Range.endExclusive;
      at2 = seq2Range.endExclusive;
    }
    expect(a.elements.slice(at1)).toEqual(b.elements.slice(at2));
    expect(changed).toBe(editDistance(a.elements, b.elements));
  });

  it('takes the work of a block it gives up on from the budget', () => {
    const budget = { steps: 50 };
    expect(myersDiff(new CharSequence([text(3, 200)]), new CharSequence([text(4, 200)]), budget)).toBeNull();
    expect(budget.steps).toBeLessThan(0);
  });
});
