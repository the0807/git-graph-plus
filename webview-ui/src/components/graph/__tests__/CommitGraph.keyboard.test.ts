import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import ModalHost from '../../modals/ModalHost.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { modalStore } from '../../../lib/stores/modals.svelte';
import type { Commit } from '../../../lib/types';
import { UNCOMMITTED_HASH } from '../../../../../src/git/uncommitted';
import { renderCommitGraph, makeCommit, makeGraphData } from './CommitGraph.helpers';

beforeEach(() => {
  // The shared setup resets the stores; only what differs from their defaults
  // is set here (a scroll test turns auto-load back on).
  uiStore.autoLoadHistory = false;
  // The modals the graph opens render in ModalHost, as in the app.
  render(ModalHost, { flowConfig: null });
});

describe('CommitGraph keyboard focus', () => {
  it('has a single tab stop: the selected row, else the first row', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two'), makeCommit('h3', 'three')]));
    uiStore.selectedCommitHash = null;
    const { container } = renderCommitGraph();
    await tick();
    const stops = () => [...container.querySelectorAll<HTMLElement>('.commit-row[tabindex="0"]')].map(r => r.dataset.hash);
    expect(stops()).toEqual(['h1']);
    uiStore.selectedCommitHash = 'h2';
    await tick();
    expect(stops()).toEqual(['h2']);
    uiStore.selectedCommitHash = null;
  });

  it("puts only the tab-stop row's ref badges in the tab order", async () => {
    const withBranch = (hash: string): Commit => ({ ...makeCommit(hash, hash), refs: [{ type: 'branch', name: `b-${hash}` }] });
    commitStore.setData(makeGraphData([withBranch('h1'), withBranch('h2'), withBranch('h3')]));
    uiStore.selectedCommitHash = 'h2';
    const { container } = renderCommitGraph();
    await tick();
    const tabbableBadges = [...container.querySelectorAll<HTMLElement>('.ref-badge[tabindex="0"]')].map(b => b.textContent?.trim());
    expect(tabbableBadges).toEqual(['b-h2']);
  });

  it('arrow navigation moves DOM focus to the newly selected row', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two'), makeCommit('h3', 'three')]));
    uiStore.selectedCommitHash = 'h1';
    const { container } = renderCommitGraph();
    await tick();
    container.querySelector<HTMLElement>('.commit-row[data-hash="h1"]')!.focus();
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await tick(); await tick();
    expect(uiStore.selectedCommitHash).toBe('h2');
    expect((document.activeElement as HTMLElement).dataset.hash).toBe('h2');
    // Reached by keyboard: the row shows the focus ring.
    expect(container.querySelector('.commit-row.focus-ring')?.getAttribute('data-hash')).toBe('h2');
    uiStore.selectedCommitHash = null;
  });

  describe('Esc spent elsewhere', () => {
    async function armed() {
      commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two')]));
      uiStore.multiSelectArmed = true;
      uiStore.selectedCommitHashes = ['h1', 'h2'];
      uiStore.showBottomPanel = true;
      renderCommitGraph();
      await tick();
    }

    it('leaves the multi-selection alone while a modal takes the Esc', async () => {
      await armed();
      modalStore.openStashSave();
      await fireEvent.keyDown(window, { key: 'Escape' });
      expect(uiStore.showBottomPanel).toBe(true);
      modalStore.closeStashSave();
      uiStore.exitMultiSelect();
    });

    it('leaves the multi-selection alone when another control handled the Esc', async () => {
      await armed();
      const consume = (e: Event) => e.preventDefault();
      document.body.addEventListener('keydown', consume);
      await fireEvent.keyDown(document.body, { key: 'Escape' });
      document.body.removeEventListener('keydown', consume);
      expect(uiStore.showBottomPanel).toBe(true);
      await fireEvent.keyDown(window, { key: 'Escape' });
      expect(uiStore.showBottomPanel).toBe(false);
      uiStore.exitMultiSelect();
    });
  });

  it('a mouse-focused row shows no focus ring, even after a later key press', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two')]));
    uiStore.selectedCommitHash = null;
    const { container } = renderCommitGraph();
    await tick();
    const row = container.querySelector<HTMLElement>('.commit-row[data-hash="h1"]')!;
    await fireEvent.pointerDown(row);
    row.focus();
    await tick();
    expect(container.querySelector('.commit-row.focus-ring')).toBeNull();
    await fireEvent.keyDown(window, { key: 'Escape' });
    await tick();
    expect(container.querySelector('.commit-row.focus-ring')).toBeNull();
  });

  it('clearing the selection drops a keyboard focus ring, like a mouse-selected row', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two'), makeCommit('h3', 'three')]));
    uiStore.selectedCommitHash = 'h1';
    const { container } = renderCommitGraph();
    await tick();
    container.querySelector<HTMLElement>('.commit-row[data-hash="h1"]')!.focus();
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await tick(); await tick();
    expect(container.querySelector('.commit-row.focus-ring')?.getAttribute('data-hash')).toBe('h2');
    // Esc in App clears the selection this way.
    uiStore.selectCommit(null);
    await tick();
    expect(container.querySelector('.commit-row.focus-ring')).toBeNull();
  });

  it('the ring returns when ↓ after Esc re-selects the row that still has focus', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two')]));
    uiStore.selectedCommitHash = 'h2';
    const { container } = renderCommitGraph();
    await tick();
    container.querySelector<HTMLElement>('.commit-row[data-hash="h2"]')!.focus();
    await fireEvent.keyDown(window, { key: 'ArrowUp' });
    await tick(); await tick();
    expect((document.activeElement as HTMLElement).dataset.hash).toBe('h1');
    uiStore.selectCommit(null);
    await tick();
    expect(container.querySelector('.commit-row.focus-ring')).toBeNull();
    // Nothing selected: ↓ starts at the top, h1, which already holds DOM focus.
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await tick(); await tick();
    expect(uiStore.selectedCommitHash).toBe('h1');
    expect(container.querySelector('.commit-row.focus-ring')?.getAttribute('data-hash')).toBe('h1');
    uiStore.selectedCommitHash = null;
  });

  it('arrow navigation does not steal focus from outside the graph', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one'), makeCommit('h2', 'two')]));
    uiStore.selectedCommitHash = 'h1';
    renderCommitGraph();
    await tick();
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    await tick(); await tick();
    expect(uiStore.selectedCommitHash).toBe('h2');
    expect(document.activeElement).toBe(outside);
    outside.remove();
    uiStore.selectedCommitHash = null;
  });
});

describe('CommitGraph Esc during a bisect', () => {

  it('spends the Esc that resets a found bisect, so the app does not also close the panel', async () => {
    commitStore.setData(makeGraphData([makeCommit('h1', 'one')]));
    renderCommitGraph({ bisectActive: true, bisectCulpritHash: 'h1' });
    await tick();
    globalThis.__postedMessages = [];
    const esc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(globalThis.__postedMessages.map(m => (m.data as { type?: string }).type)).toContain('bisectReset');
  });
});

describe('CommitGraph jump path', () => {
  afterEach(() => { cleanup(); uiStore.selectedCommitHash = null; });

  // X and the merge M both have P1 as first parent; M also merges P2.
  function data(uncommittedSubject: string) {
    return [
      makeCommit(UNCOMMITTED_HASH, uncommittedSubject),
      makeCommit('x0000000', 'x', ['p1000000']),
      makeCommit('m0000000', 'merge', ['p1000000', 'p2000000']),
      makeCommit('p2000000', 'p2', ['p1000000']),
      makeCommit('p1000000', 'p1'),
    ];
  }

  it('survives an uncommitted-row update: Ctrl+Up still retraces to where the jump came from', async () => {
    commitStore.setData(makeGraphData(data('1 file')));
    renderCommitGraph();
    await tick();
    uiStore.selectedCommitHash = 'm0000000';
    await tick();
    await fireEvent.keyDown(window, { key: 'ArrowDown', ctrlKey: true });
    expect(uiStore.selectedCommitHash).toBe('p1000000');
    // Saving a file replaces only the uncommitted row.
    commitStore.replaceUncommittedRow(makeCommit(UNCOMMITTED_HASH, '2 files'));
    await tick();
    await fireEvent.keyDown(window, { key: 'ArrowUp', ctrlKey: true });
    expect(uiStore.selectedCommitHash).toBe('m0000000');
  });
});
