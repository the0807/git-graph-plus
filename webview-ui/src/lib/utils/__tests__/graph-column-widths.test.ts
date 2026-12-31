import { beforeEach, describe, expect, it } from 'vitest';
import { uiPrefs } from '../../stores/uiPrefs.svelte';
import { GraphColumnSizes } from '../graph-column-widths.svelte';

// Messages keep 120, and the lines at least 120.
function sizes(viewWidth: number, linesWidth = 100) {
  return new GraphColumnSizes({
    fitting: () => ({ author: 130, hash: 60, date: 140 }),
    viewWidth: () => viewWidth,
    linesWidth: () => linesWidth,
  });
}

describe('GraphColumnSizes', () => {
  beforeEach(() => uiPrefs.reset());

  it('fits what is in the columns until the user sets a width', () => {
    const s = sizes(1000);
    expect(s.shown).toEqual({ author: 130, hash: 60, date: 140 });
    s.set('author', 220);
    expect(s.shown).toEqual({ author: 220, hash: 60, date: 140 });
    expect(s.total).toBe(420);
  });

  it('gives only the one that is reset its width back', () => {
    const s = sizes(1000);
    s.set('author', 220);
    s.set('hash', 100);
    s.reset('author');
    expect(s.shown).toEqual({ author: 130, hash: 100, date: 140 });
  });

  it('shows a column made wider as wide as its content where there is no room, and keeps its width', () => {
    sizes(1000).set('author', 300);
    sizes(1000).set('date', 80);
    expect(sizes(600).shown).toEqual({ author: 130, hash: 60, date: 80 });
    expect(sizes(1000).shown).toEqual({ author: 300, hash: 60, date: 80 });
  });

  it('can still be changed where another one had to give way', () => {
    sizes(1200).set('hash', 300);
    const s = sizes(600);
    s.set('author', 150);
    expect(s.shown).toEqual({ author: 150, hash: 60, date: 140 });
  });

  it('stops before the graph would start to scroll sideways', () => {
    // 1000 - 120 for messages - 400 of lines - 330 of columns leaves 150.
    expect(sizes(1000, 400).max('author')).toBe(280);
    expect(sizes(5000).max('author')).toBe(400);
  });

  it('keeps some of the lines of a graph that scrolls sideways already', () => {
    expect(sizes(700, 3000).max('author')).toBe(260);
    expect(sizes(300, 3000).max('author')).toBe(130);
  });
});
