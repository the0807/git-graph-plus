import { describe, it, expect, vi } from 'vitest';
import { separatorKeyValue, type SeparatorRange } from '../separator-keys';

const range: SeparatorRange = { value: 50, min: 20, max: 80, step: 10, increase: 'ArrowUp' };
const key = (name: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: name, cancelable: true, ...init });

describe('separatorKeyValue', () => {
  it('moves by a step, and to the limits with Home and End', () => {
    expect(separatorKeyValue(key('ArrowUp'), range)).toBe(60);
    expect(separatorKeyValue(key('ArrowDown'), range)).toBe(40);
    expect(separatorKeyValue(key('Home'), range)).toBe(20);
    expect(separatorKeyValue(key('End'), range)).toBe(80);
    expect(separatorKeyValue(key('ArrowRight'), { ...range, increase: 'ArrowLeft' })).toBe(40);
  });

  it('stays within the limits', () => {
    expect(separatorKeyValue(key('ArrowUp'), { ...range, value: 75 })).toBe(80);
    expect(separatorKeyValue(key('ArrowDown'), { ...range, value: 25 })).toBe(20);
  });

  it('keeps a key it handles from the graph, and leaves the others alone', () => {
    const up = key('ArrowUp');
    const stop = vi.spyOn(up, 'stopPropagation');
    separatorKeyValue(up, range);
    expect(up.defaultPrevented).toBe(true);
    expect(stop).toHaveBeenCalled();

    for (const other of [key('ArrowLeft'), key('Enter'), key('ArrowUp', { ctrlKey: true })]) {
      expect(separatorKeyValue(other, range)).toBeNull();
      expect(other.defaultPrevented).toBe(false);
    }
  });
});
