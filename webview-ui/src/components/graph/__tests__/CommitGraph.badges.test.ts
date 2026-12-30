import { fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import * as checkoutFlow from '../../../lib/checkout-flow';
import { HOVER_DELAY_MS } from '../../../lib/hover-delay';
import { badgeCard } from '../../../lib/stores/badge-card.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import type { Ref } from '../../../lib/types';
import { makeCommit, makeGraphData, renderCommitGraph } from './CommitGraph.helpers';

// A row without room for its badges: every one is 200px wide here, in a graph of 800px.

const REFS: Ref[] = [
  { type: 'head', name: 'main' }, { type: 'branch', name: 'dev' }, { type: 'branch', name: 'topic' },
  { type: 'tag', name: 'v1' }, { type: 'tag', name: 'v2' }, { type: 'tag', name: 'v3' },
];
const graph = (refs = REFS) => makeGraphData([{ ...makeCommit('h1', 'first', ['h2']), refs }, makeCommit('h2', 'second')]);

const texts = (selector: string) => [...document.querySelectorAll(selector)].map(el => el.textContent!.trim());
const inRow = () => texts('.commit-row[data-hash="h1"] .ref-badge');
const inCard = () => texts('.badge-card:not([inert]) .ref-badge');
const count = (kind: string) => document.querySelector<HTMLElement>(`[data-badge-count="h1:${kind}"]`)!;
const cardBadge = (name: string) => [...document.querySelectorAll<HTMLElement>('.badge-card:not([inert]) .ref-badge')].find(b => b.textContent!.trim() === name)!;
async function wait(ms: number) {
  vi.advanceTimersByTime(ms);
  await tick();
}

let checkout: MockInstance<typeof checkoutFlow.checkoutRefBadge>;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, 0, this.matches('.ref-badge') ? 200 : 0, 20);
  });
  checkout = vi.spyOn(checkoutFlow, 'checkoutRefBadge').mockReturnValue(true);
  uiStore.dblClickCheckoutRefBadge = true;
  branchStore.branches = ['main', 'dev', 'topic'].map(name => ({ name, current: name === 'main', hash: 'h1', ahead: 0, behind: 0 }));
  commitStore.setData(graph());
  renderCommitGraph();
  await tick();
  await tick();
});
afterEach(() => {
  badgeCard.dismiss();
  branchStore.reset();
  uiStore.selectedCommitHash = null;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('folded ref badges', () => {
  it('are counted by kind, and measured anew only when the row changes', async () => {
    expect(inRow()).toEqual(['main', '+2', '+3']);
    expect(count('tag').getAttribute('aria-label')).toBe('3 more tag(s)');
    const kept = count('tag');
    commitStore.setData(graph());
    await tick();
    expect(count('tag')).toBe(kept);
    commitStore.setData(graph(REFS.slice(0, 5)));
    await tick();
    await tick();
    expect(inRow()).toEqual(['main', '+2', '+2']);
  });

  it('are in a card of the hovered kind, which the mouse can go into', async () => {
    await fireEvent.mouseEnter(count('tag'));
    expect(inCard()).toEqual([]);
    await wait(HOVER_DELAY_MS);
    expect(inCard()).toEqual(['v1', 'v2', 'v3']);
    await fireEvent.mouseLeave(count('tag'));
    await fireEvent.mouseEnter(document.querySelector('.badge-card')!);
    await wait(1000);
    expect(inCard()).toEqual(['v1', 'v2', 'v3']);
    await fireEvent.mouseLeave(document.querySelector('.badge-card')!);
    // Past another count on the way back into the card, then to that one.
    await fireEvent.mouseEnter(count('branch'));
    await wait(100);
    await fireEvent.mouseLeave(count('branch'));
    await fireEvent.mouseEnter(document.querySelector('.badge-card')!);
    await wait(1000);
    expect(inCard()).toEqual(['v1', 'v2', 'v3']);
    await fireEvent.mouseLeave(document.querySelector('.badge-card')!);
    await fireEvent.mouseEnter(count('branch'));
    await wait(150);
    expect(inCard()).toEqual(['dev', 'topic']);
    await fireEvent.mouseLeave(count('branch'));
    await wait(1000);
    expect(inCard()).toEqual([]);
  });

  it('stay in their card when the count of another row goes', async () => {
    const both = (second: Ref[]) => {
      const data = graph();
      data.commits[1].refs = second;
      return data;
    };
    const others = ['w1', 'w2', 'w3', 'w4'].map((name): Ref => ({ type: 'tag', name }));
    commitStore.setData(both(others));
    await tick();
    await tick();
    expect(document.querySelector('[data-badge-count="h2:tag"]')).not.toBeNull();
    await fireEvent.mouseEnter(count('tag'));
    await wait(HOVER_DELAY_MS);
    commitStore.setData(both([]));
    await tick();
    await tick();
    expect(document.querySelector('[data-badge-count="h2:tag"]')).toBeNull();
    await wait(1000);
    expect(inCard()).toEqual(['v1', 'v2', 'v3']);
  });

  it('open at once by a click, which does not select the commit, and close by a press elsewhere', async () => {
    await fireEvent.click(count('tag'));
    expect(inCard()).toEqual(['v1', 'v2', 'v3']);
    expect(uiStore.selectedCommitHash).toBeNull();
    // Not closed by a second one.
    await fireEvent.click(count('tag'));
    await fireEvent.mouseDown(cardBadge('v1'));
    expect(inCard()).toHaveLength(3);
    await fireEvent.mouseDown(document.body);
    expect(inCard()).toEqual([]);
    await fireEvent.click(count('tag'));
    await fireEvent.mouseLeave(count('tag'));
    await wait(1000);
    expect(inCard()).toEqual([]);
  });

  it('are checked out by a double-click, and their card has the menu of the commit', async () => {
    await fireEvent.click(count('branch'));
    await fireEvent.dblClick(cardBadge('topic'));
    await wait(0);
    expect(checkout).toHaveBeenCalledWith({ type: 'branch', name: 'topic' });
    expect(inCard()).toEqual([]);
    await fireEvent.click(count('branch'));
    await fireEvent.contextMenu(cardBadge('dev'));
    await tick();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    expect(inCard()).toEqual([]);
  });

  it('are used from the keyboard, which leaves the selection of the graph alone', async () => {
    await fireEvent.keyDown(count('tag'), { key: 'Tab' });
    count('tag').focus();
    await fireEvent.keyDown(count('tag'), { key: 'Enter' });
    await tick();
    expect(document.activeElement).toBe(cardBadge('v1'));
    await fireEvent.keyDown(cardBadge('v1'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cardBadge('v2'));
    await fireEvent.mouseLeave(document.querySelector('.badge-card')!);
    await wait(1000);
    expect(uiStore.selectedCommitHash).toBeNull();
    await fireEvent.keyDown(cardBadge('v2'), { key: 'Escape' });
    expect(inCard()).toEqual([]);
    expect(document.activeElement).toBe(count('tag'));
    await fireEvent.keyDown(count('tag'), { key: 'Enter' });
    await tick();
    await fireEvent.keyDown(cardBadge('v1'), { key: 'Enter' });
    // The browser runs microtasks before the card's own handler sees the key.
    await tick();
    await tick();
    expect(inCard()).toEqual(['v1', 'v2', 'v3']);
    await wait(0);
    expect(checkout).toHaveBeenCalledWith({ type: 'tag', name: 'v1' });
    expect(inCard()).toEqual([]);
  });

  it('open for a branch that is dragged over them, to be dropped on', async () => {
    let under: Element | null = null;
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => under);
    const move = async (to: Element, x: number) => {
      under = to;
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: 0 }));
      await tick();
    };
    const main = document.querySelector('.commit-row[data-hash="h1"] .ref-badge')!;
    await fireEvent.pointerDown(main, { button: 0, clientX: 0, clientY: 0 });
    await move(count('tag'), 50);
    expect(inCard()).toEqual([]);
    await move(count('branch'), 60);
    expect(inCard()).toEqual(['dev', 'topic']);
    await move(cardBadge('topic'), 70);
    await wait(1000);
    expect(cardBadge('topic').classList.contains('drag-over')).toBe(true);
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 70, clientY: 0 }));
    await tick();
    expect(document.querySelector('[role="menu"]')!.textContent).toContain('topic');
    expect(inCard()).toEqual([]);
  });
});
