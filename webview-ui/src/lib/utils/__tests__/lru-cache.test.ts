import { describe, it, expect } from 'vitest';
import { LruCache } from '../lru-cache';

describe('LruCache', () => {
  it('drops the least recently used entry past its size', () => {
    const c = new LruCache<string, number>(2);
    c.set('a', 1);
    c.set('b', 2);
    c.get('a'); // a is now newer than b
    c.set('c', 3);
    expect(c.get('b')).toBeUndefined();
    expect(c.get('a')).toBe(1);
    expect(c.get('c')).toBe(3);
    expect(c.size).toBe(2);
  });

  it('updates a key in place without evicting another', () => {
    const c = new LruCache<string, number>(2);
    c.set('a', 1);
    c.set('b', 2);
    c.set('a', 3);
    expect(c.get('a')).toBe(3);
    expect(c.get('b')).toBe(2);
  });
});
