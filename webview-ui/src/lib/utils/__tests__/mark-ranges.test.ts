import { describe, it, expect } from 'vitest';
import { markRanges } from '../mark-ranges';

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
