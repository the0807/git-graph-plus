import { describe, it, expect, vi } from 'vitest';
import { measureColumnWidth } from '../measure-column';

const limits = { min: 60, max: 300, fallback: 150 };

/** An element whose width is 10px per character. */
function cell(): HTMLElement {
  const el = document.createElement('div');
  vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => ({ width: el.textContent!.length * 10 }) as DOMRect);
  return el;
}

describe('measureColumnWidth', () => {
  it('fits the widest text, with a pixel for rounding, and leaves the element empty', () => {
    const el = cell();
    expect(measureColumnWidth(el, ['10mo ago', '59 min. ago', 'now'], limits)).toBe(111);
    expect(el.textContent).toBe('');
  });

  it('stays within the limits', () => {
    expect(measureColumnWidth(cell(), ['now'], limits)).toBe(60);
    expect(measureColumnWidth(cell(), ['x'.repeat(50)], limits)).toBe(300);
  });

  it('falls back when there is nothing to measure with', () => {
    expect(measureColumnWidth(undefined, ['now'], limits)).toBe(150);
    expect(measureColumnWidth(document.createElement('div'), ['now'], limits)).toBe(150);
  });
});
