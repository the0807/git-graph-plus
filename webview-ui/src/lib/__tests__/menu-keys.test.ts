import { describe, it, expect } from 'vitest';
import { menuItemForKey } from '../menu-keys';

describe('menuItemForKey', () => {
  it('moves between the items, wrapping, and from outside to either end', () => {
    const items = ['a', 'b', 'c'];
    const cases: Array<[string, string | null, string | undefined]> = [
      ['ArrowDown', 'a', 'b'], ['ArrowDown', 'c', 'a'], ['ArrowDown', null, 'a'],
      ['ArrowUp', 'b', 'a'], ['ArrowUp', 'a', 'c'], ['ArrowUp', null, 'c'],
      ['Home', 'c', 'a'], ['End', 'a', 'c'], ['Enter', 'a', undefined],
    ];
    for (const [key, from, to] of cases) expect(menuItemForKey(key, items, from), `${key} from ${from}`).toBe(to);
    expect(menuItemForKey('ArrowDown', [], null)).toBeUndefined();
  });
});
