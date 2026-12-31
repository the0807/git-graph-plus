import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiffData, DiffMode } from '../../types';
import { highlightDiff } from '../diff-highlight';
import { DrawnLines, LINES_AHEAD } from '../drawn-lines';
import { getHighlighter } from '../highlighter';

type Line = DiffData['hunks'][number]['lines'][number];

const LINES = 3000;
const before = Array.from({ length: LINES }, (_, i) => `const v${i} = ${i};`);
/** Line `at` is changed; with the whole file or with its lines alone. */
function diffOf(at: number, whole: boolean): DiffData {
  const after = before.with(at - 1, 'let changed = 1;');
  const lines = before.flatMap((content, i): Line[] => i === at - 1
    ? [{ type: 'delete', content, oldLineNumber: at }, { type: 'add', content: after[i], newLineNumber: at }]
    : [{ type: 'context', content, oldLineNumber: i + 1, newLineNumber: i + 1 }]);
  const hunks = [{ oldStart: 1, oldLines: LINES, newStart: 1, newLines: LINES, header: '', lines }];
  return { file: 'a.ts', hunks, content: whole ? { oldText: before.join('\n'), newText: after.join('\n') } : undefined } as DiffData;
}

describe('the colours of a long diff', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it.each([
    ['inline', 10, true], ['side-by-side', 10, true], ['side-by-side', 2900, true], ['inline', 10, false],
  ] as Array<[DiffMode, number, boolean]>)('go as far as its lines are drawn, then on (%s, change at %i, whole file %s)', async (mode, at, whole) => {
    const h = await getHighlighter();
    const diff = diffOf(at, whole);
    const options = { hunks: diff.hunks, mode, userTheme: null, fallbackTheme: 'dark-plus', languages: null, requestGrammar: async () => null };
    const all = await highlightDiff(h, diff, { ...options, stale: () => false });

    const drawn = new DrawnLines();
    let size = 0, pauses = 0, stale = false, ended = false;
    const run = highlightDiff(h, diff, { ...options, drawn, stale: () => stale, onProgress: (lines, caughtUp) => { size = lines.size; if (caughtUp) pauses++; } });
    void run.then(() => { ended = true; });
    const sides = whole && mode === 'side-by-side' ? 2 : 1;
    await vi.waitFor(() => expect(pauses).toBeGreaterThan(0), 10_000);
    expect(size).toBeGreaterThanOrEqual(LINES_AHEAD * sides);
    expect(size).toBeLessThan((LINES_AHEAD + 100) * sides);

    for (const count of ['old', 'new', 'all'] as const) drawn.add(count, 500);
    await vi.waitFor(() => expect(size).toBeGreaterThanOrEqual((LINES_AHEAD + 500) * sides), 10_000);
    expect(ended).toBe(false);
    for (const count of ['old', 'new', 'all'] as const) drawn.add(count, LINES);
    expect(await run).toEqual(all);

    // Another file was opened while it waited.
    const next = new DrawnLines();
    pauses = 0;
    const left = highlightDiff(h, diff, { ...options, drawn: next, stale: () => stale, onProgress: (_, caughtUp) => { if (caughtUp) pauses++; } });
    await vi.waitFor(() => expect(pauses).toBeGreaterThan(0), 10_000);
    stale = true;
    next.add('old', LINES);
    expect(await left).toBeNull();
  }, 60_000);

  it('come for the drawn lines of one side when the other has nothing more to do', async () => {
    const h = await getHighlighter();
    const added = Array.from({ length: LINES }, (_, i): Line => ({ type: 'add', content: before[i], newLineNumber: i + 1 }));
    const diff = {
      file: 'a.ts', content: { oldText: 'x;\n', newText: before.join('\n') },
      hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: LINES, header: '', lines: [{ type: 'delete', content: 'x;', oldLineNumber: 1 }, ...added] }],
    } as DiffData;
    const told = vi.fn();
    void highlightDiff(h, diff, {
      hunks: diff.hunks, mode: 'inline', userTheme: null, fallbackTheme: 'dark-plus', languages: null, requestGrammar: async () => null, stale: () => false, drawn: new DrawnLines(),
      onProgress: (lines, caughtUp) => { if (caughtUp) told(lines.has('old:1'), lines.has('new:1')); },
    });
    await vi.waitFor(() => expect(told).toHaveBeenCalledWith(true, true), 10_000);
  }, 30_000);
});
