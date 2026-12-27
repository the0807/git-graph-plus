import { describe, it, expect, vi } from 'vitest';
import { buildDiffLineMenu } from '../diff-line-menu';
import type { ReverseTarget } from '../diff-line-menu';

const target = (over: Partial<ReverseTarget> = {}): ReverseTarget => ({
  commitHash: 'abc', file: 'a.ts', hunkIndex: 2, selectionText: '', x: 0, y: 0, ...over,
});

describe('buildDiffLineMenu', () => {
  it('offers only reversing the hunk without a selection', () => {
    const reverse = vi.fn();
    const items = buildDiffLineMenu(target(), { copy: vi.fn(), reverse });
    expect(items).toHaveLength(1);
    expect(items[0].danger).toBe(true);
    items[0].action();
    expect(reverse).toHaveBeenCalledWith();
  });

  it('copies the selected text, and the selected lines even when blank', () => {
    const copy = vi.fn();
    const items = buildDiffLineMenu(target({ selectionText: 'foo', copyLinesText: '', copyLinesCount: 1 }), { copy, reverse: vi.fn() });
    expect(items.map(i => i.label)).toEqual(['Copy', 'Copy Lines (1)', 'Reverse Hunk']);
    items[0].action();
    items[1].action();
    expect(copy.mock.calls).toEqual([['foo'], ['']]);
  });

  it('reverses just the selected lines from their own item', () => {
    const reverse = vi.fn();
    const items = buildDiffLineMenu(target({ selectedLineIndices: [3, 4] }), { copy: vi.fn(), reverse });
    expect(items.map(i => i.label)).toEqual(['Reverse Hunk', 'Reverse Selected Lines (2)']);
    items[1].action();
    expect(reverse).toHaveBeenCalledWith([3, 4]);
  });
});
