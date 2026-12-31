import { describe, expect, it } from 'vitest';
import { createShownRows } from '../shown-rows';

describe('createShownRows', () => {
  const commits = [...'abcdefgh'];

  it('keeps the rows both ranges have, whichever way it goes', () => {
    const shown = createShownRows<string>();
    const first = shown(commits, { start: 2, end: 6 });
    expect(first).toEqual([{ commit: 'c', index: 2 }, { commit: 'd', index: 3 }, { commit: 'e', index: 4 }, { commit: 'f', index: 5 }]);
    const down = shown(commits, { start: 3, end: 7 });
    expect(down.map(row => row.commit).join('')).toBe('defg');
    expect(down.slice(0, 3).every((row, i) => row === first[i + 1])).toBe(true);
    const up = shown(commits, { start: 1, end: 5 });
    expect(up).toEqual([1, 2, 3, 4].map(index => ({ commit: commits[index], index })));
    expect(up[2]).toBe(down[0]);
  });

  it('takes nothing over after a jump, past the end or from another list', () => {
    const shown = createShownRows<string>();
    const before = shown(commits, { start: 0, end: 2 });
    expect(shown(commits, { start: 6, end: 20 })).toEqual([{ commit: 'g', index: 6 }, { commit: 'h', index: 7 }]);
    shown(commits, { start: 0, end: 2 });
    const other = shown([...commits], { start: 0, end: 2 });
    expect(other).toEqual(before);
    expect(other[0]).not.toBe(before[0]);
  });
});
