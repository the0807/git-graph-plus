import { describe, it, expect } from 'vitest';
import { createWordDiffBudget, diffBlock, hunkWordRanges, markRanges, type LineMarks } from '../wordDiff';

/** Renders marks inline: [changed], | insertion point, FULL whole line. */
function show(lines: string[], marks: LineMarks[]): string[] {
  return lines.map((line, i) => {
    const m = marks[i];
    if (m.full) return `FULL ${line}`;
    let out = '';
    let last = 0;
    for (const r of [...m.ranges].sort((x, y) => x.start - y.start)) {
      out += line.slice(last, r.start) + (r.start === r.end ? '|' : `[${line.slice(r.start, r.end)}]`);
      last = r.end;
    }
    return out + line.slice(last);
  });
}

function diff(oldLines: string[], newLines: string[]) {
  const r = diffBlock(oldLines, newLines)!;
  return { old: show(oldLines, r.old), new: show(newLines, r.new) };
}

describe('diffBlock (VS Code inner changes)', () => {
  it('marks only the changed characters inside a word', () => {
    expect(diff(['const t = 10000;'], ['const t = 15000;'])).toEqual({
      old: ['const t = 1[0]000;'],
      new: ['const t = 1[5]000;'],
    });
  });

  it('marks an insertion with a point on the other side', () => {
    expect(diff(['let label = "baz qux";'], ['let label = "baz quux";'])).toEqual({
      old: ['let label = "baz q|ux";'],
      new: ['let label = "baz q[u]ux";'],
    });
  });

  it('widens to the whole word when less than 2/3 of it stayed equal', () => {
    expect(diff(['// demo (v2)'], ['// demo (v3)'])).toEqual({
      old: ['// demo ([v2])'],
      new: ['// demo ([v3])'],
    });
  });

  it('marks fully replaced lines of a block as whole lines', () => {
    // The ";" left between the two changes is too short to keep (removeShortMatches).
    const r = diff(
      ['const retries = 5;', '', 'export function load() {', '}'],
      ['const retries = 7;'],
    );
    expect(r.old).toEqual(['const retries = [5;]', 'FULL ', 'FULL export function load() {', 'FULL }']);
    expect(r.new).toEqual(['const retries = [7;]']);
  });

  it('marks a pure insertion block as whole lines', () => {
    expect(diffBlock([], ['a();', 'b();'])!.new).toEqual([
      { full: true, ranges: [] },
      { full: true, ranges: [] },
    ]);
  });

  it('ignores leading and trailing whitespace, like the editor default', () => {
    expect(diff(['  const x = 1;  '], ['const x = 1;'])).toEqual({
      old: ['  const x = 1;  '],
      new: ['const x = 1;'],
    });
  });

  it('keeps offsets right on indented lines', () => {
    expect(diff(['    if (a > b) {'], ['    if (a >= b) {'])).toEqual({
      old: ['    if (a >| b) {'],
      new: ['    if (a >[=] b) {'],
    });
  });

  it('marks a non-ASCII word as a whole', () => {
    expect(diff(['const m = "안녕하세요 세계";'], ['const m = "안녕하세요 여러분";'])).toEqual({
      old: ['const m = "안녕하세요 [세계]";'],
      new: ['const m = "안녕하세요 [여러분]";'],
    });
  });

  it('handles blocks large enough for the Myers algorithm', () => {
    const oldLines = Array.from({ length: 20 }, (_, i) => `const value${i} = ${i};`);
    const newLines = oldLines.map((l, i) => (i === 7 ? 'const value7 = 700;' : l));
    const r = diff(oldLines, newLines);
    expect(r.old[7]).toBe('const value7 = [7];');
    expect(r.new[7]).toBe('const value7 = [700];');
    expect(r.old.filter((l) => l.includes('[') || l.includes('|') || l.startsWith('FULL'))).toHaveLength(1);
  });

  // No wall-clock bound, which flakes on a slow runner: the 5s timeout
  // catches a diff that no longer gives up.
  it('gives up on a large block of mostly different text', () => {
    const text = (seed: number) =>
      Array.from({ length: 150 }, (_, i) => `${seed}:${((i * 7919 + seed * 104729) % 99991).toString(36).repeat(8)}`);
    expect(diffBlock(text(1), text(2))).toBeNull();
  }, 5_000);

  it('returns null for a very large block', () => {
    expect(diffBlock(['a'.repeat(15_000)], ['b'.repeat(15_000)])).toBeNull();
  });
});

describe('diffBlock with characters outside the BMP', () => {
  it('marks a whole emoji, never one half of its surrogate pair', () => {
    const result = diffBlock(['x = "😀"'], ['x = "😃"'])!;
    for (const [line, marks] of [['x = "😀"', result.old[0]], ['x = "😃"', result.new[0]]] as const) {
      expect(marks.ranges.length).toBeGreaterThan(0);
      for (const r of marks.ranges) expect(line.slice(r.start, r.end)).toBe(line.slice(5, 7));
    }
  });
});

describe('hunkWordRanges', () => {
  it('refines each run of changed lines between context lines as one block', () => {
    const lines = [
      { type: 'context' as const, content: 'a();' },
      { type: 'delete' as const, content: 'let x = 1;' },
      { type: 'add' as const, content: 'let x = 2;' },
      { type: 'context' as const, content: 'b();' },
      { type: 'add' as const, content: 'c();' },
    ];
    const m = hunkWordRanges(lines);
    expect(m.get(1)).toEqual({ full: false, ranges: [{ start: 8, end: 9 }] });
    expect(m.get(2)).toEqual({ full: false, ranges: [{ start: 8, end: 9 }] });
    expect(m.get(4)).toEqual({ full: true, ranges: [] });
    expect(m.has(0)).toBe(false);
    expect(m.has(3)).toBe(false);
  });

  it('leaves lines without inner changes out', () => {
    const lines = [
      { type: 'delete' as const, content: '  x();' },
      { type: 'add' as const, content: 'x();' },
    ];
    expect(hunkWordRanges(lines).size).toBe(0);
  });
});

describe('markRanges', () => {
  it('wraps ranges of plain escaped text', () => {
    expect(markRanges('a &lt; b', [{ start: 2, end: 3 }], 'w')).toBe('a <span class="w">&lt;</span> b');
  });

  it('closes and reopens a mark across token spans', () => {
    const html = '<span style="color:#f00">foo</span><span style="color:#0f0">bar</span>';
    expect(markRanges(html, [{ start: 1, end: 5 }], 'w')).toBe(
      '<span style="color:#f00">f<span class="w">oo</span></span>'
      + '<span style="color:#0f0"><span class="w">ba</span>r</span>',
    );
  });

  it('handles several ranges and leaves no empty marks', () => {
    const html = '<span style="color:#f00">ab</span>cd';
    expect(markRanges(html, [{ start: 0, end: 2 }, { start: 3, end: 4 }], 'w')).toBe(
      '<span style="color:#f00"><span class="w">ab</span></span>c<span class="w">d</span>',
    );
  });

  it('renders an empty range as an insertion point, also at the end', () => {
    expect(markRanges('abc', [{ start: 1, end: 1 }], 'w')).toBe('a<span class="w word-empty"></span>bc');
    expect(markRanges('abc', [{ start: 3, end: 3 }], 'w')).toBe('abc<span class="w word-empty"></span>');
  });

  it('returns the html unchanged without ranges', () => {
    expect(markRanges('<b>x</b>', [], 'w')).toBe('<b>x</b>');
  });
});

describe('the word-diff budget shared by a file\'s hunks', () => {
  it('marks a hunk while work is left, and none once an earlier hunk used it up', () => {
    const hunk = [
      { type: 'delete' as const, content: 'const a = 1;' },
      { type: 'add' as const, content: 'const a = 2;' },
    ];
    const budget = createWordDiffBudget();
    expect(hunkWordRanges(hunk, budget).size).toBeGreaterThan(0);
    // What the file's earlier hunks would have spent.
    budget.steps = 0;
    expect(hunkWordRanges(hunk, budget).size).toBe(0);
  });
});

