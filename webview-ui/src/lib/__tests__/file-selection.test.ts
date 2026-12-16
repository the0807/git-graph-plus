import { describe, it, expect } from 'vitest';
import { toggleFileSelection } from '../file-selection';

describe('toggleFileSelection', () => {
  it('adds a file and shows it', () => {
    const next = toggleFileSelection({ selected: new Set(['a']), current: 'a' }, 'b');
    expect([...next.selected]).toEqual(['a', 'b']);
    expect(next.current).toBe('b');
  });

  it('removes the shown file and shows the last one still selected', () => {
    const next = toggleFileSelection({ selected: new Set(['a', 'b', 'c']), current: 'c' }, 'c');
    expect([...next.selected]).toEqual(['a', 'b']);
    expect(next.current).toBe('b');
  });

  it('keeps the shown file when another is removed', () => {
    expect(toggleFileSelection({ selected: new Set(['a', 'b']), current: 'a' }, 'b').current).toBe('a');
  });

  it('shows nothing once the last file is removed', () => {
    const next = toggleFileSelection({ selected: new Set(['a']), current: 'a' }, 'a');
    expect(next.selected.size).toBe(0);
    expect(next.current).toBeNull();
  });

  it('leaves the given selection untouched', () => {
    const selected = new Set(['a']);
    toggleFileSelection({ selected, current: 'a' }, 'b');
    expect([...selected]).toEqual(['a']);
  });
});
