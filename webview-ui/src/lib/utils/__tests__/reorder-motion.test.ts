import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/svelte';
import { makeCommit } from '../../../__tests__/commit-fixture';
import { replyToLatest, settle } from '../../../__tests__/host-reply';
import InteractiveRebase from '../../../components/rebase/InteractiveRebase.svelte';
import { uiStore } from '../../stores/ui.svelte';

const ROW = 26;
let slid: string[];
/** How far a row is seen from its place, as halfway through a slide. */
let off: Record<string, number>;
let cancelled: number;

const isRow = (el: Element): el is HTMLElement => el.classList.contains('todo-item');
const nameOf = (row: Element) => row.querySelector('.todo-hash')!.textContent.trim();
const placeOf = (row: Element) => [...row.parentElement!.children].indexOf(row) * ROW;

beforeEach(() => {
  [slid, off, cancelled] = [[], {}, 0];
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return isRow(this) ? placeOf(this) : 0; });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(ROW);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return isRow(this) ? new DOMRect(0, placeOf(this) + (off[nameOf(this)] ?? 0), 400, ROW) : new DOMRect(0, 0, 400, 400);
  });
  vi.spyOn(Element.prototype, 'animate').mockImplementation(function (this: Element, frames) {
    if (isRow(this)) slid.push(`${nameOf(this)} ${(frames as Keyframe[])[0].translate}`);
    return { cancel: () => { cancelled++; off = {}; } } as unknown as Animation;
  });
});
afterEach(() => { vi.restoreAllMocks(); uiStore.animations = true; });

async function open() {
  globalThis.__postedMessages = [];
  const { container } = render(InteractiveRebase, { base: 'base', onClose: vi.fn() });
  replyToLatest('getRebaseCommits', 'rebaseCommitsData', { commits: ['a', 'b', 'c'].map(h => makeCommit(h)) });
  await settle();
  await waitFor(() => expect(container.querySelectorAll('.todo-item')).toHaveLength(3));
  slid = [];
  return [...container.querySelectorAll<HTMLElement>('.todo-item')];
}
const down = () => fireEvent.keyDown(window, { key: 'ArrowDown', shiftKey: true });
const at = (type: string, row: number) => new MouseEvent(type, { clientX: 10, clientY: row * ROW + 13, bubbles: true });

describe('followReorder', () => {
  it('slides the rows that changed places, and only for a new order', async () => {
    await open();
    await fireEvent.keyDown(window, { key: 'd' });
    expect(slid).toEqual([]);
    await down();
    expect(slid).toEqual(['b 0 26px', 'a 0 -26px']);
  });

  it('goes on from where a row is seen when the order changes on the way', async () => {
    await open();
    await down();
    slid = [];
    off = { a: -10 };
    await down();
    expect(cancelled).toBe(2);
    expect(slid).toEqual(['c 0 26px', 'a 0 -36px']);
  });

  it('leaves the dragged row, and swaps by place while the other one still slides', async () => {
    const rows = await open();
    await fireEvent(rows[0], at('pointerdown', 0));
    await fireEvent(window, at('pointermove', 1));
    expect(slid).toEqual(['b 0 26px']);
    // b is still seen under the pointer.
    off = { b: 26 };
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(rows[1]);
    await fireEvent(window, at('pointermove', 1));
    expect([...rows[0].parentElement!.children].map(nameOf)).toEqual(['b', 'a', 'c']);
    await fireEvent(window, at('pointerup', 1));
  });

  it('does not move anything with motion off', async () => {
    await open();
    uiStore.animations = false;
    await down();
    expect(slid).toEqual([]);
  });
});
