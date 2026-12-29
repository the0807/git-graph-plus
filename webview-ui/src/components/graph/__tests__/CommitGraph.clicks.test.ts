import { describe, it, expect, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import ModalHost from '../../modals/ModalHost.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { settle } from '../../../__tests__/host-reply';
import { UNCOMMITTED_HASH } from '../../../../../src/git/uncommitted';
import { renderCommitGraph, makeCommit, makeGraphData, doubleClick } from './CommitGraph.helpers';

beforeEach(() => {
  // The shared setup resets the stores; only what differs from their defaults
  // is set here (a scroll test turns auto-load back on).
  uiStore.autoLoadHistory = false;
  // The modals the graph opens render in ModalHost, as in the app.
  render(ModalHost, { flowConfig: null });
});

describe('CommitGraph ref badge clicks (#117)', () => {
  beforeEach(() => {
    uiStore.exitMultiSelect();
    uiStore.selectedCommitHash = null;
  });

  function branchData() {
    const head = makeCommit('h1', 'first', ['h2']);
    head.refs = [{ type: 'branch', name: 'feature' }];
    const older = makeCommit('h2', 'second');
    older.refs = [{ type: 'tag', name: 'v1' }];
    return makeGraphData([head, older]);
  }

  async function renderGraph() {
    commitStore.setData(branchData());
    const { container } = renderCommitGraph();
    await tick();
    const badges = container.querySelectorAll<HTMLElement>('.ref-badge');
    const rows = container.querySelectorAll<HTMLElement>('.commit-row');
    return { container, badges, rows };
  }

  it('a single click on a ref badge does not select the commit', async () => {
    const { badges } = await renderGraph();
    await fireEvent.click(badges[0]);
    await settle();
    expect(uiStore.selectedCommitHash).toBeNull();
  });

  it('a slow double click on a ref badge does not flash-select and still checks out', async () => {
    const { badges } = await renderGraph();
    globalThis.__postedMessages = [];
    await fireEvent.click(badges[0]);
    await settle();
    await fireEvent.click(badges[0]);
    await fireEvent.dblClick(badges[0]);
    expect(uiStore.selectedCommitHash).toBeNull();
    expect(globalThis.__postedMessages.some((m) => (m.data as { type?: string }).type === 'checkDirty')).toBe(true);
  });

  it('clicking the commit row outside a badge still selects it', async () => {
    const { rows } = await renderGraph();
    await fireEvent.click(rows[0]);
    await settle();
    expect(uiStore.selectedCommitHash).toBe('h1');
  });

  it('Ctrl/Cmd+click on a ref badge still reaches the row for multi-select', async () => {
    const { badges } = await renderGraph();
    await fireEvent.click(badges[0], { ctrlKey: true });
    await tick();
    expect(uiStore.selectedCommitHashes).toContain('h1');
  });

  it('a ref badge click picks the good commit while bisect is waiting for one', async () => {
    const { container, badges, rows } = await renderGraph();
    await fireEvent.contextMenu(rows[0], { clientX: 10, clientY: 10 });
    await tick();
    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && (el.textContent ?? '').trim() === 'Bisect: Select as Bad');
    expect(item).toBeTruthy();
    await fireEvent.click(item!);
    await tick();
    globalThis.__postedMessages = [];
    await fireEvent.click(badges[1]);
    await tick();
    const start = globalThis.__postedMessages
      .map(m => m.data as { type?: string; payload?: { bad?: string; good?: string } })
      .find(m => m.type === 'bisectStart');
    expect(start?.payload).toEqual({ bad: 'h1', good: 'h2' });
  });
});

describe('CommitGraph picking the good commit of a bisect', () => {
  it('ignores the uncommitted row and takes Enter on a commit', async () => {
    commitStore.setData(makeGraphData([
      makeCommit(UNCOMMITTED_HASH, 'Uncommitted changes'), makeCommit('h1', 'one', ['h2']), makeCommit('h2', 'two'),
    ]));
    const { container } = renderCommitGraph();
    await tick();
    const rows = container.querySelectorAll<HTMLElement>('.commit-row');
    await fireEvent.contextMenu(rows[1], { clientX: 10, clientY: 10 });
    await tick();
    await fireEvent.click(Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && (el.textContent ?? '').trim() === 'Bisect: Select as Bad')!);
    await tick();
    globalThis.__postedMessages = [];
    await fireEvent.click(rows[0]);
    await fireEvent.keyDown(rows[0], { key: 'Enter' });
    expect(globalThis.__postedMessages).toEqual([]);
    await fireEvent.keyDown(rows[2], { key: 'Enter' });
    expect(globalThis.__postedMessages.map(m => m.data)).toEqual([{ type: 'bisectStart', payload: { bad: 'h1', good: 'h2' } }]);
  });
});

describe('CommitGraph row clicks and double-click checkout (#134)', () => {
  beforeEach(() => {
    uiStore.exitMultiSelect();
    uiStore.selectedCommitHash = null;
    globalThis.__postedMessages = [];
  });

  function graphData() {
    const head = makeCommit('h1', 'first', ['h2']);
    head.refs = [{ type: 'head', name: 'main' }];
    const older = makeCommit('h2', 'second');
    older.refs = [{ type: 'branch', name: 'feature' }];
    return makeGraphData([head, older]);
  }

  async function renderGraph() {
    commitStore.setData(graphData());
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'h1' }];
    const { container } = renderCommitGraph();
    await tick();
    globalThis.__postedMessages = [];
    const rows = container.querySelectorAll<HTMLElement>('.commit-row');
    const badge = Array.from(container.querySelectorAll<HTMLElement>('.ref-badge'))
      .find(el => (el.textContent ?? '').includes('feature'))!;
    return { container, rows, badge };
  }

  const checkedOut = () => globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'checkDirty');

  it('a plain click selects the commit at once, with no delay', async () => {
    const { rows } = await renderGraph();
    await fireEvent.click(rows[1], { detail: 1 });
    expect(uiStore.selectedCommitHash).toBe('h2');
  });

  it('a double-click checks out and leaves the commit selected', async () => {
    const { rows } = await renderGraph();
    await doubleClick(rows[1]);
    expect(uiStore.selectedCommitHash).toBe('h2');
    expect(checkedOut()).toBe(true);
  });

  it('a double-click on the HEAD row or the checked-out branch badge does not check out', async () => {
    const { container, rows } = await renderGraph();
    await doubleClick(rows[0]);
    expect(uiStore.selectedCommitHash).toBe('h1');
    expect(checkedOut()).toBe(false);
    const headBadge = Array.from(container.querySelectorAll<HTMLElement>('.ref-badge'))
      .find(el => (el.textContent ?? '').includes('main'))!;
    await doubleClick(headBadge);
    expect(checkedOut()).toBe(false);
  });

  it('a double-click on the already-selected commit keeps it selected', async () => {
    const { rows } = await renderGraph();
    await fireEvent.click(rows[1], { detail: 1 });
    await doubleClick(rows[1]);
    expect(uiStore.selectedCommitHash).toBe('h2');
  });

  it('with commit-row double-click checkout off, a double-click only selects', async () => {
    uiStore.dblClickCheckoutCommitRow = false;
    const { rows, badge } = await renderGraph();
    await doubleClick(rows[1]);
    expect(uiStore.selectedCommitHash).toBe('h2');
    expect(checkedOut()).toBe(false);
    // Badges are their own setting.
    await doubleClick(badge);
    expect(checkedOut()).toBe(true);
  });

  it('with ref-badge double-click checkout off, a badge acts as part of the row', async () => {
    uiStore.dblClickCheckoutRefBadge = false;
    const { rows, badge } = await renderGraph();
    await doubleClick(badge);
    expect(uiStore.selectedCommitHash).toBe('h2');
    expect(checkedOut()).toBe(false);
    // Rows are their own setting.
    await doubleClick(rows[1]);
    expect(checkedOut()).toBe(true);
  });

  it('Enter on a badge that checks out stops there, so its row is not selected too', async () => {
    const { badge } = await renderGraph();
    uiStore.selectedCommitHash = null;
    await fireEvent.keyDown(badge, { key: 'Enter' });
    expect(checkedOut()).toBe(true);
    expect(uiStore.selectedCommitHash).toBeNull();
  });

  it('Space on a badge checks out, as on any button', async () => {
    const { badge } = await renderGraph();
    await fireEvent.keyDown(badge, { key: ' ' });
    expect(checkedOut()).toBe(true);
  });

  it('a badge shows its focus ring for the keyboard, not for a click', async () => {
    const { badge } = await renderGraph();
    await fireEvent.keyDown(window, { key: 'Tab' });
    await fireEvent.focus(badge);
    expect(badge.hasAttribute('data-focus-ring')).toBe(true);
    await fireEvent.blur(badge);
    expect(badge.hasAttribute('data-focus-ring')).toBe(false);
    await fireEvent.pointerDown(badge);
    await fireEvent.focus(badge);
    expect(badge.hasAttribute('data-focus-ring')).toBe(false);
  });

  it('is a grid whose rows tell their position and selection', async () => {
    const { rows } = await renderGraph();
    const grid = rows[0].closest('[role="grid"]')!;
    expect(grid.getAttribute('role')).toBe('grid');
    expect(grid.getAttribute('aria-rowcount')).toBe(String(rows.length));
    expect(grid.getAttribute('aria-label')).toBeTruthy();
    await fireEvent.keyDown(rows[1], { key: ' ' });
    expect(Array.from(rows, r => r.getAttribute('aria-selected'))).toEqual(Array.from(rows, (_, i) => String(i === 1)));
    expect(rows[1].getAttribute('aria-rowindex')).toBe('2');
    expect(rows[1].querySelectorAll('[role="gridcell"]')).toHaveLength(5);
  });

  it('with ref-badge double-click checkout off, Enter on a badge checks nothing out either', async () => {
    uiStore.dblClickCheckoutRefBadge = false;
    const { badge } = await renderGraph();
    await fireEvent.keyDown(badge, { key: 'Enter' });
    expect(checkedOut()).toBe(false);
    expect(uiStore.selectedCommitHash).toBe('h2');
  });

  it('a double-click in selection mode never checks out', async () => {
    const { rows } = await renderGraph();
    await fireEvent.click(rows[0], { ctrlKey: true });
    expect(uiStore.multiSelectArmed).toBe(true);
    await doubleClick(rows[1]);
    expect(checkedOut()).toBe(false);
  });
});
