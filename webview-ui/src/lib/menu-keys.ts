/** The item an arrow key, Home or End moves to in an open menu, wrapping at
 *  the ends; undefined for any other key, or an empty menu. */
export function menuItemForKey<T>(key: string, items: readonly T[], current: T | null): T | undefined {
  const at = current === null ? -1 : items.indexOf(current);
  switch (key) {
    case 'ArrowDown': return items[(at + 1) % items.length];
    case 'ArrowUp': return items[(Math.max(at, 0) - 1 + items.length) % items.length];
    case 'Home': return items[0];
    case 'End': return items[items.length - 1];
    default: return undefined;
  }
}
