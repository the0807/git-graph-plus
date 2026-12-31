import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiffData } from '../../types';
import { highlightDiff } from '../diff-highlight';
import { highlightFileLines } from '../highlight-tokens';
import { getHighlighter } from '../highlighter';

type Line = DiffData['hunks'][number]['lines'][number];

/** A diff of the whole file that puts `added` for the lines from `at` to `at + removed`. */
function diffOf(before: string[], at: number, removed: number, added: string[]): DiffData {
  const after = [...before.slice(0, at), ...added, ...before.slice(at + removed)];
  const lines: Line[] = [
    ...before.slice(0, at).map((content, i): Line => ({ type: 'context', content, oldLineNumber: i + 1, newLineNumber: i + 1 })),
    ...before.slice(at, at + removed).map((content, i): Line => ({ type: 'delete', content, oldLineNumber: at + i + 1 })),
    ...added.map((content, i): Line => ({ type: 'add', content, newLineNumber: at + i + 1 })),
    ...before.slice(at + removed).map((content, i): Line => ({ type: 'context', content, oldLineNumber: at + removed + i + 1, newLineNumber: at + added.length + i + 1 })),
  ];
  const text = (all: string[]) => all.map(line => `${line}\n`).join('');
  return {
    file: 'a.ts', hunks: [{ oldStart: 1, oldLines: before.length, newStart: 1, newLines: after.length, header: '', lines }],
    content: { oldText: text(before), newText: text(after) },
  } as DiffData;
}

describe('the two sides of a diff', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  // The comment is open where the sides part.
  const source = [
    ...Array.from({ length: 70 }, (_, i) => `const v${i} = "text ${i}";`),
    '/* a comment', ...Array.from({ length: 30 }, (_, i) => `const inside = ${i};`), '*/',
    ...Array.from({ length: 40 }, (_, i) => `const w${i} = ${i};`),
  ];

  it.each([['inline', 90, 3], ['side-by-side', 90, 3], ['side-by-side', 90, 0], ['inline', 5, 1], ['side-by-side', 141, 1]] as const)(
    'have the colours each has on its own (%s, at line %i)', async (mode, at, removed) => {
      const h = await getHighlighter();
      const diff = diffOf(source, at, removed, ['*/ const added = 1;', 'let x = `a']);
      const tokenize = vi.spyOn(h, 'codeToTokens');
      const reported: number[] = [];
      const lines = await highlightDiff(h, diff, {
        hunks: diff.hunks, mode, userTheme: null, fallbackTheme: 'dark-plus', languages: null, requestGrammar: async () => null, stale: () => false,
        onProgress: some => { reported.push(some.size); },
      });
      const calls = tokenize.mock.calls.length;
      const all = new Set(Array.from({ length: 200 }, (_, i) => i + 1));
      const alone = {
        old: await highlightFileLines(h, diff.content!.oldText, 'typescript', 'dark-plus', all, () => false),
        new: await highlightFileLines(h, diff.content!.newText, 'typescript', 'dark-plus', all, () => false),
      };
      expect(lines!.size).toBeGreaterThan(140);
      for (const [key, html] of lines!) {
        const [side, n] = key.split(':');
        expect(html, key).toBe(alone[side as 'old' | 'new']!.get(Number(n)));
      }
      const wholeCalls = tokenize.mock.calls.length - calls;
      if (at > 20) expect(calls).toBeLessThan(wholeCalls);
    });
});
