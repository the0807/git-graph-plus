import { describe, expect, it } from 'vitest';
import { clipPath, pathWith, rowMorph, overtaken } from '../row-morph';

const morph = (before: string, after: string) => rowMorph([...before], [...after]);

describe('rowMorph', () => {
  it('closes the gap of a fold: its rows shrink in place, those below move up', () => {
    const m = morph('abcd', 'ad');
    // The middle of a, b, c and d in the old graph.
    expect([15, 45, 75, 105].map(m.toNew)).toEqual([15, 30, 30, 45]);
    expect([15, 45].map(m.fromOld)).toEqual([15, 105]);
  });

  it('makes room the same way back', () => {
    const m = morph('ad', 'abcd');
    expect([15, 45, 75, 105].map(m.fromOld)).toEqual([15, 30, 30, 45]);
    expect([15, 45].map(m.toNew)).toEqual([15, 105]);
  });

  it('is continuous past both ends, and moves nothing for a pin', () => {
    const m = morph('abcd', 'ad');
    expect([-10, 120, 150].map(m.toNew)).toEqual([-10, 60, 90]);
    expect([-10, 60].map(m.fromOld)).toEqual([-10, 120]);
    const same = morph('abc', 'abc');
    expect([0, 47, 89, 200].map(same.fromOld)).toEqual([0, 47, 89, 200]);
  });

  it('moves the rows that kept their order when another changed its own', () => {
    // With the reflog's commits, git can list some of the others elsewhere.
    const m = morph('abcde', 'acdxbe');
    expect([...'abcdef'].filter(m.keeps).join('')).toBe('acde');
    // b shrinks where it was, and x and b grow below d.
    expect([15, 45, 75, 105, 135].map(m.toNew)).toEqual([15, 30, 45, 75, 165]);
    expect([105, 135].map(m.fromOld)).toEqual([120, 120]);
  });

  it('is quick for a long history', () => {
    const rows = Array.from({ length: 100_000 }, (_, i) => `h${i}`);
    expect(rows.filter(rowMorph(rows, rows.filter((_, i) => i % 3 !== 0)).keeps)).toHaveLength(66_666);
  });
});

describe('clipPath', () => {
  const d = 'M 5 15 L 5 100 Q 17 100, 17 130 L 17 400 C 17 419, 5 411, 5 430 L 5 9000';

  it('keeps the commands in view, from the point before them', () => {
    expect(pathWith(clipPath(d, 110, 300), y => y)).toBe('M 5 100 Q 17 100, 17 130 L 17 400');
    expect(pathWith(clipPath(d, 0, 9999), y => y)).toBe(d);
  });

  it('moves every y, and only y', () => {
    expect(pathWith(clipPath(d, 0, 120), y => y + 1)).toBe('M 5 16 L 5 101 Q 17 101, 17 131');
  });
});

describe('overtaken', () => {
  it('names the parts that another one passes, not those that only make room', () => {
    const line = (...keys: string[]) => new Map(keys.map((key, i) => [key, i * 10]));
    const cases: Array<[string[], string[], string[]]> = [
      [['main', 'login', 'v1'], ['main', 'login', 'v1'], []],
      [['develop', 'main', 'login', 'v1'], ['login', 'main', 'develop', 'v1'], ['main', 'develop']],
      [['main', 'v1'], ['new', 'main', 'v1'], []],
    ];
    for (const [before, after, passed] of cases) expect([...overtaken(line(...before), line(...after))], after.join(' ')).toEqual(passed);
  });
});
