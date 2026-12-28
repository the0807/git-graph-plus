import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import ModalHost from '../../modals/ModalHost.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import { renderCommitGraph, makeCommit, makeGraphData } from './CommitGraph.helpers';

beforeEach(() => {
  // The shared setup resets the stores; only what differs from their defaults
  // is set here (a scroll test turns auto-load back on).
  uiStore.autoLoadHistory = false;
  // The modals the graph opens render in ModalHost, as in the app.
  render(ModalHost, { flowConfig: null });
});

describe('CommitGraph simplify and collapsible merges (#95)', () => {
  const M = 'm'.repeat(40);
  const P = 'p'.repeat(40);

  function setupMerge(fold: 'collapsed' | 'expanded') {
    const data = makeGraphData([makeCommit(M, 'Merge feature', [P]), makeCommit(P, 'base')]);
    data.dots![0] = { ...data.dots![0], type: 'merge', fold };
    if (fold === 'collapsed') {
      data.collapsedCount = { [M]: 2 };
    }
    commitStore.setData(data);
  }

  function posted(type: string) {
    return globalThis.__postedMessages
      .map(m => m.data as { type?: string; payload?: Record<string, unknown> })
      .filter(m => m.type === type);
  }

  beforeEach(() => { globalThis.__postedMessages = []; });

  it('current-branch dimming walks across hidden commits via graphParents', async () => {
    const head = makeCommit('a', 'head', ['b']);
    head.refs = [{ type: 'head', name: 'main' }];
    const below = makeCommit('d', 'below');
    commitStore.setData({ ...makeGraphData([head, below]), graphParents: { a: ['d'] }, simplifiedCount: { a: 1 } });
    const { container } = renderCommitGraph();
    await tick();
    const rows = container.querySelectorAll<HTMLElement>('.commit-row');
    expect(rows[1].classList.contains('other-branch')).toBe(false);
  });

  it('shows +N on a commit above a Simplify-hidden run, with no fold control', async () => {
    commitStore.setData({ ...makeGraphData([makeCommit('a', 'a', ['b']), makeCommit('b', 'b')]), simplifiedCount: { a: 3 } });
    const { container } = renderCommitGraph();
    await tick();
    const count = container.querySelector<HTMLElement>('.fold-count')!;
    expect(count.textContent?.trim()).toBe('+3');
    expect(count.getAttribute('aria-label')).toBe('3 commits hidden');
    expect(container.querySelector('.fold-hit')).toBeNull();
    expect(container.querySelector('svg.graph-lines path[stroke-dasharray]')).toBeNull();
  });

  it('merges fold and Simplify counts into one badge', async () => {
    setupMerge('collapsed');
    commitStore.simplifiedCount = { [M]: 3 };
    const { container } = renderCommitGraph();
    await tick();
    const counts = container.querySelectorAll<HTMLElement>('.fold-count');
    expect(counts).toHaveLength(1);
    expect(counts[0].textContent?.trim()).toBe('+5');
    expect(counts[0].getAttribute('aria-label')).toBe('5 commits hidden (2 in merge, 3 by Simplify)');
  });

  it('renders a fold hit button only for dots with fold', async () => {
    setupMerge('expanded');
    const { container } = renderCommitGraph();
    await tick();
    const hits = container.querySelectorAll<HTMLButtonElement>('.fold-hit');
    expect(hits).toHaveLength(1);
    expect(hits[0].getAttribute('aria-label')).toBe('Collapse Merge');
    expect(container.querySelectorAll('svg.graph-lines .fold-chevron')).toHaveLength(1);
  });

  it('fold hit toggles without selecting the row', async () => {
    setupMerge('expanded');
    const { container } = renderCommitGraph();
    await tick();
    const outside = vi.fn();
    document.addEventListener('pointerdown', outside);
    const hit = container.querySelector<HTMLButtonElement>('.fold-hit')!;
    await fireEvent.pointerDown(hit);
    await fireEvent.click(hit);
    document.removeEventListener('pointerdown', outside);
    expect(outside).not.toHaveBeenCalled();
    expect(posted('setMergeCollapsed')).toEqual([{ type: 'setMergeCollapsed', payload: { hash: M, collapsed: true } }]);
    expect(uiStore.selectedCommitHash).toBeNull();
  });

  it('collapsed merge shows +N with only the count in its label', async () => {
    setupMerge('collapsed');
    const { container } = renderCommitGraph();
    await tick();
    const count = container.querySelector<HTMLElement>('.fold-count')!;
    expect(count.textContent?.trim()).toBe('+2');
    expect(count.getAttribute('aria-label')).toBe('2 commits hidden');
    expect(container.querySelector('.fold-hit')!.getAttribute('aria-label')).toBe('Expand Merge');
  });

  it('ArrowLeft collapses and ArrowRight expands the selected merge; ignored in inputs', async () => {
    setupMerge('expanded');
    renderCommitGraph();
    uiStore.selectedCommitHash = M;
    await tick();
    await fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(posted('setMergeCollapsed')).toHaveLength(0);
    await fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(posted('setMergeCollapsed').at(-1)!.payload).toEqual({ hash: M, collapsed: true });

    setupMerge('collapsed');
    await tick();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    await fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(posted('setMergeCollapsed')).toHaveLength(1);
    input.remove();
    await fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(posted('setMergeCollapsed').at(-1)!.payload).toEqual({ hash: M, collapsed: false });
  });

  it('leaves plain arrows to the commit details while a file is selected there', async () => {
    setupMerge('expanded');
    renderCommitGraph();
    uiStore.selectedCommitHash = M;
    uiStore.commitFileSelected = true;
    await tick();
    try {
      await fireEvent.keyDown(window, { key: 'ArrowLeft' });
      expect(posted('setMergeCollapsed')).toHaveLength(0);
      await fireEvent.keyDown(window, { key: 'ArrowDown' });
      expect(uiStore.selectedCommitHash).toBe(M);
    } finally {
      uiStore.commitFileSelected = false;
    }
  });

  it('hides the fold menu items while a Show in Graph slice is pinned', async () => {
    setupMerge('expanded');
    uiStore.slice = { hash: M };
    const { container } = renderCommitGraph();
    await tick();
    await fireEvent.contextMenu(container.querySelectorAll<HTMLElement>('.commit-row')[0], { clientX: 10, clientY: 10 });
    await tick();
    const labels = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .filter(el => el.children.length === 0)
      .map(el => (el.textContent ?? '').trim());
    expect(labels).not.toContain('Collapse All Merges');
    expect(labels).not.toContain('Fold Merges');
    uiStore.slice = null;
  });

  it('right-clicking a fold marker opens that commit\'s menu', async () => {
    setupMerge('expanded');
    const { container } = renderCommitGraph();
    await tick();
    await fireEvent.contextMenu(container.querySelector<HTMLElement>('.fold-hit')!, { clientX: 10, clientY: 10 });
    await tick();
    const labels = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .filter(el => el.children.length === 0)
      .map(el => (el.textContent ?? '').trim());
    expect(labels).toContain('Fold Merges');
  });

  async function menuLabels(container: HTMLElement, row = 0): Promise<string[]> {
    await fireEvent.contextMenu(container.querySelectorAll<HTMLElement>('.commit-row')[row], { clientX: 10, clientY: 10 });
    await tick();
    // The folding entries are in a submenu when there are several.
    const folding = screen.queryByRole('menuitem', { name: 'Fold Merges' });
    if (folding) await fireEvent.mouseEnter(folding);
    return Array.from(container.querySelectorAll<HTMLElement>('*'))
      .filter(el => el.children.length === 0)
      .map(el => (el.textContent ?? '').trim());
  }

  it('offers only "Collapse All Merges" while a merge is expanded, in a merge group above Save Patch', async () => {
    setupMerge('expanded');
    const { container } = renderCommitGraph();
    await tick();
    const labels = await menuLabels(container);
    expect(labels).toContain('Collapse Merge');
    expect(labels).not.toContain('Expand All Merges');
    const one = labels.indexOf('Collapse Merge');
    expect(labels.slice(one, one + 2)).toEqual(['Collapse Merge', 'Collapse All Merges']);
    expect(labels.indexOf(i18n.t('graph.savePatch'))).toBeGreaterThan(one);
    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && (el.textContent ?? '').trim() === 'Collapse All Merges')!;
    await fireEvent.click(item);
    expect(posted('setAllMergesCollapsed')).toEqual([{ type: 'setAllMergesCollapsed', payload: { collapsed: true } }]);
  });

  it('offers only "Expand All Merges" when every shown merge is collapsed', async () => {
    setupMerge('collapsed');
    const { container } = renderCommitGraph();
    await tick();
    const labels = await menuLabels(container);
    expect(labels).toContain('Expand All Merges');
    expect(labels).not.toContain('Collapse All Merges');
  });

  it('offers both when some merges are open and others folded', async () => {
    const data = makeGraphData([
      makeCommit('m1', 'Merge one', ['m2']),
      makeCommit('m2', 'Merge two', ['b']),
      makeCommit('b', 'base'),
    ]);
    data.dots![0] = { ...data.dots![0], type: 'merge', fold: 'expanded' };
    data.dots![1] = { ...data.dots![1], type: 'merge', fold: 'collapsed' };
    data.collapsedCount = { m2: 1 };
    commitStore.setData(data);
    const { container } = renderCommitGraph();
    await tick();
    const labels = await menuLabels(container);
    const one = labels.indexOf('Collapse Merge');
    expect(labels.slice(one, one + 3)).toEqual(['Collapse Merge', 'Collapse All Merges', 'Expand All Merges']);
  });

  it('offers neither when no merge can be folded', async () => {
    commitStore.setData(makeGraphData([makeCommit('a', 'one', ['b']), makeCommit('b', 'two')]));
    const { container } = renderCommitGraph();
    await tick();
    const labels = await menuLabels(container);
    expect(labels).not.toContain('Expand All Merges');
    expect(labels).not.toContain('Collapse All Merges');
  });
});
