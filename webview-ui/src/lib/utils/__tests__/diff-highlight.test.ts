import { describe, it, expect, vi } from 'vitest';
import type { HighlighterCore } from 'shiki';
import type { DiffData } from '../../types';
import type { FileLinesOptions } from '../highlight-tokens';

// Shiki itself is out of scope here: a highlight is the line wrapped in <b>.
vi.mock('../highlighter-languages', () => ({
  ensureFileLanguage: vi.fn(async (_h: unknown, path: string) => (path.endsWith('.ts') ? 'ts' : null)),
}));
vi.mock('../highlighter-theme', () => ({
  ensureSyntaxTheme: vi.fn(async () => 'user-theme'),
}));
vi.mock('../highlight-tokens', async (original) => ({
  ...await original<typeof import('../highlight-tokens')>(),
  highlightFileLines: vi.fn(async (_h: unknown, text: string, _l: string, _t: string, wanted: Set<number>, _c: unknown, { onSlice }: FileLinesOptions = {}) => {
    const lines = text.split('\n');
    const all = [...wanted].map(n => [n, `<b>${lines[n - 1]}</b>`] as const);
    onSlice?.(new Map(all.slice(0, 1)));
    await Promise.resolve();
    return new Map(all);
  }),
  highlightLineSync: vi.fn((_h: unknown, content: string) => `<b>${content}</b>`),
  yieldToEventLoop: vi.fn(async () => {}),
}));

import { highlightDiff, wantedLineNumbers } from '../diff-highlight';

const h = {} as HighlighterCore;
const hunks: DiffData['hunks'] = [{
  oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, header: '',
  lines: [
    { type: 'context', content: 'a', oldLineNumber: 1, newLineNumber: 1 },
    { type: 'delete', content: 'b', oldLineNumber: 2 },
    { type: 'add', content: 'B', newLineNumber: 2 },
  ],
}] as DiffData['hunks'];

const options = (over: object = {}) => ({
  hunks, mode: 'inline' as const, userTheme: null, fallbackTheme: 'dark-plus', languages: null,
  requestGrammar: async () => null, stale: () => false, ...over,
});

describe('wantedLineNumbers', () => {
  it('shows deleted lines on the old side and the rest on the new side inline', () => {
    expect([...wantedLineNumbers(hunks, 'old', 'inline')]).toEqual([2]);
    expect([...wantedLineNumbers(hunks, 'new', 'inline')]).toEqual([1, 2]);
  });

  it('shows context lines on both sides side by side', () => {
    expect([...wantedLineNumbers(hunks, 'old', 'side-by-side')]).toEqual([1, 2]);
  });
});

describe('highlightDiff', () => {
  it('highlights each side of the whole file by file line', async () => {
    const diff = { file: 'a.ts', hunks, content: { oldText: 'a\nb', newText: 'a\nB' } } as DiffData;
    const map = await highlightDiff(h, diff, options());
    expect(map?.get('old:2')).toBe('<b>b</b>');
    expect(map?.get('new:2')).toBe('<b>B</b>');
  });

  it('reports the first lines before the rest are done', async () => {
    const diff = { file: 'a.ts', hunks, content: { oldText: 'a\nb', newText: 'a\nB' } } as DiffData;
    const reported: string[][] = [];
    const map = await highlightDiff(h, diff, options({
      mode: 'side-by-side', onProgress: (lines: Map<string, string>) => reported.push([...lines.keys()]),
    }));
    expect(reported).toEqual([['old:1']]);
    expect(map?.size).toBe(4);
  });

  it('falls back to line by line without the file content', async () => {
    const map = await highlightDiff(h, { file: 'a.ts', hunks } as DiffData, options());
    expect(map?.get('1-2')).toBe('<b>B</b>');
  });

  it('yields between slices line by line, and stops once stale', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 60));
    const sizes: number[] = [];
    const diff = { file: 'a.ts', hunks } as DiffData;
    await highlightDiff(h, diff, options({ onProgress: (lines: Map<string, string>) => sizes.push(lines.size) }));
    expect(sizes).toEqual([1, 2, 3]);
    let left = 3;
    expect(await highlightDiff(h, diff, options({ stale: () => left-- <= 0 }))).toBeNull();
    vi.restoreAllMocks();
  });

  it('takes a long file from its top, unless the first change is far down', async () => {
    const long = Array.from({ length: 30_000 }, () => 'x').join('\n');
    const at = (n: number) => ({
      file: 'a.ts', content: { oldText: '', newText: long },
      hunks: [{ oldStart: 1, lines: [n, 30_000].map(newLineNumber => ({ type: 'add', content: 'x', newLineNumber })) }],
    }) as unknown as DiffData;
    const keys = async (diff: DiffData) => [...(await highlightDiff(h, diff, options({ hunks: diff.hunks })))!.keys()];
    expect(await keys(at(5))).toEqual(['new:5', 'new:30000']);
    expect(await keys(at(20_000))).toEqual(['1-0', '1-1']);
  });

  it('is empty when nothing can highlight the file, and null once stale', async () => {
    expect((await highlightDiff(h, { file: 'a.bin', hunks } as DiffData, options()))?.size).toBe(0);
    expect(await highlightDiff(h, { file: 'a.ts', hunks } as DiffData, options({ stale: () => true }))).toBeNull();
  });
});
