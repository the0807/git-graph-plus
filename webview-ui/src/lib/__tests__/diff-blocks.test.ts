import { describe, expect, it } from 'vitest';
import { BLOCK_ROWS, diffBlocks, widestLines } from '../diff-blocks';

describe('diffBlocks', () => {
  it('cuts long hunks and covers every row once', () => {
    const blocks = diffBlocks([5, BLOCK_ROWS, BLOCK_ROWS * 2 + 1]);
    expect(blocks.map(b => b.map(({ start, end }) => [start, end]))).toEqual([
      [[0, 5]], [[0, 48]], [[0, 48], [48, 96], [96, 97]],
    ]);
  });

  it('knows the blocks at the top of the diff, over all hunks', () => {
    expect(diffBlocks([60, 60, 60]).flat().map(b => b.first)).toEqual([true, true, true, false, false, false]);
  });

  it('has a block for a hunk without rows, whose header shows', () => {
    expect(diffBlocks([0])).toEqual([[{ start: 0, end: 0, first: true }]]);
  });
});

describe('widestLines', () => {
  const widest = (lines: string[], tabSize = 4) => widestLines(lines.map(content => ({ content })), tabSize).map(l => l.content);

  it('takes the few longest ones', () => {
    expect(widest(['a', 'aaaa', 'aa', 'aaaaa', 'aaa'])).toEqual(['aaaaa', 'aaaa', 'aaa']);
  });

  it('counts tabs up to the next stop and CJK as two columns', () => {
    expect(widest(['\t\t', 'abcdefg', '가나다라마'], 4)[0]).toBe('가나다라마');
    expect(widest(['\t\t', 'abcdefg', '가나다'], 4)[0]).toBe('\t\t');
    expect(widest(['a\t', 'abcde'], 4)[0]).toBe('abcde');
  });
});
