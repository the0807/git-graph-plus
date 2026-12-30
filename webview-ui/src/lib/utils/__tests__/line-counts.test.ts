import { describe, expect, it } from 'vitest';
import type { DiffHunk, DiffLine } from '../../types';
import { lineCountsText, linesOfDiff } from '../line-counts';

const hunk = (...types: DiffLine['type'][]): DiffHunk =>
  ({ header: '', oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: types.map(type => ({ type, content: '' })) });

describe('line counts', () => {
  it('adds up the hunks of a diff', () => {
    const diff = { file: 'a.ts', isBinary: false, isImage: false };
    expect(linesOfDiff({ ...diff, hunks: [hunk('context', 'add', 'add', 'delete'), hunk('add')] })).toEqual({ added: 3, deleted: 1 });
    expect(linesOfDiff({ ...diff, hunks: [] })).toEqual({ added: 0, deleted: 0 });
  });

  it('are put in words with separated thousands', () => {
    expect(lineCountsText({ added: 1200, deleted: 0 })).toBe('1,200 line(s) added, 0 deleted');
  });
});
