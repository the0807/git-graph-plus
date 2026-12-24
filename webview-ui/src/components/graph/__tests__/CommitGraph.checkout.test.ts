import { describe, it, expect, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import ModalHost from '../../modals/ModalHost.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { answerDirty } from '../../../__tests__/host-reply';
import { renderCommitGraph, makeCommit, makeGraphData, doubleClick } from './CommitGraph.helpers';

beforeEach(() => {
  // The shared setup resets the stores; only what differs from their defaults
  // is set here (a scroll test turns auto-load back on).
  uiStore.autoLoadHistory = false;
  // The modals the graph opens render in ModalHost, as in the app.
  render(ModalHost, { flowConfig: null });
});

// #75: "Checkout Commit" always checks out the commit itself (detached HEAD),
// ignoring any branch at it; the branch submenus / label double-click cover
// branch checkout. Only a dirty working tree asks for confirmation.
describe('Checkout Commit context menu (#75)', () => {
  const HASH = 'a'.repeat(40);

  function setupBranchedCommit() {
    const head = makeCommit('b'.repeat(40), 'latest', [HASH]);
    head.refs = [{ type: 'head', name: 'main' }];
    const target = makeCommit(HASH, 'older');
    target.refs = [
      { type: 'branch', name: 'feature' },
      { type: 'remote-branch', name: 'main', remote: 'origin' },
    ];
    commitStore.setData(makeGraphData([head, target]));
    branchStore.branches = [
      { name: 'main', current: true, ahead: 1, behind: 0, hash: head.hash, upstream: 'origin/main' },
      { name: 'feature', current: false, ahead: 0, behind: 2, hash: HASH, upstream: 'origin/feature' },
    ];
  }

  async function clickCheckoutCommit(container: HTMLElement) {
    const row = container.querySelectorAll<HTMLElement>('.commit-row')[1];
    await fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await tick();
    const item = Array.from(container.querySelectorAll<HTMLElement>('*'))
      .find(el => el.children.length === 0 && /^checkout$/i.test((el.textContent ?? '').trim()));
    expect(item).toBeTruthy();
    globalThis.__postedMessages = [];
    await fireEvent.click(item!);
    await tick();
  }

  function checkoutMessages() {
    return globalThis.__postedMessages
      .map(m => m.data as { type?: string; payload?: Record<string, unknown> })
      .filter(m => m.type === 'checkout');
  }

  it('checks out the commit hash directly on a clean tree, ignoring branches at it', async () => {
    setupBranchedCommit();
    const { container } = renderCommitGraph();
    await tick();
    await clickCheckoutCommit(container);
    await answerDirty(false);
    expect(checkoutMessages()).toEqual([{ type: 'checkout', payload: { ref: HASH, pullAfter: false } }]);
    expect(document.querySelector('.modal-warning')).toBeNull();
  });

  it('asks for confirmation only when the tree is dirty, then checks out the hash', async () => {
    setupBranchedCommit();
    const { container } = renderCommitGraph();
    await tick();
    await clickCheckoutCommit(container);
    await answerDirty(true);
    expect(checkoutMessages()).toEqual([]);
    // The modal does its own dirty check on mount.
    await answerDirty(true);
    const modal = document.querySelector<HTMLElement>('.modal')!;
    expect(modal.textContent).toMatch(/detached HEAD/i);
    expect(modal.textContent).not.toMatch(/origin\/main|feature/);
    await fireEvent.click(document.querySelector<HTMLButtonElement>('button.primary')!);
    await tick();
    expect(checkoutMessages()).toEqual([{ type: 'checkout', payload: { ref: HASH, pullAfter: false, localChanges: 'keep' } }]);
  });

  it('double-clicking a commit without branches checks it out directly on a clean tree', async () => {
    const head = makeCommit('b'.repeat(40), 'latest', [HASH]);
    head.refs = [{ type: 'head', name: 'main' }];
    commitStore.setData(makeGraphData([head, makeCommit(HASH, 'older')]));
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: head.hash }];
    const { container } = renderCommitGraph();
    await tick();
    globalThis.__postedMessages = [];
    await doubleClick(container.querySelectorAll<HTMLElement>('.commit-row')[1]);
    await tick();
    await answerDirty(false);
    expect(checkoutMessages()).toEqual([{ type: 'checkout', payload: { ref: HASH, pullAfter: false } }]);
    expect(document.querySelector('.modal')).toBeNull();
  });

  function setupStash() {
    const head = makeCommit('b'.repeat(40), 'latest', [HASH]);
    head.refs = [{ type: 'head', name: 'main' }];
    const stash = makeCommit(HASH, 'WIP on main');
    stash.refs = [{ type: 'stash', name: 'stash@{0}' }];
    commitStore.setData(makeGraphData([head, stash]));
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: head.hash }];
  }

  it('double-clicking a stash row selects it and checks nothing out', async () => {
    setupStash();
    const { container } = renderCommitGraph();
    await tick();
    globalThis.__postedMessages = [];
    await doubleClick(container.querySelectorAll<HTMLElement>('.commit-row')[1]);
    await tick();
    await answerDirty(false);
    expect(checkoutMessages()).toEqual([]);
    expect(globalThis.__postedMessages.some(m => (m.data as { type?: string }).type === 'checkDirty')).toBe(false);
    expect(uiStore.selectedCommitHash).toBe(HASH);
  });

  it('a stash badge acts as its row: a click selects it, a double-click checks nothing out', async () => {
    setupStash();
    const { container } = renderCommitGraph();
    await tick();
    const badge = Array.from(container.querySelectorAll<HTMLElement>('.ref-badge'))
      .find(el => (el.textContent ?? '').includes('stash@{0}'))!;
    globalThis.__postedMessages = [];
    await doubleClick(badge);
    await tick();
    await answerDirty(false);
    expect(checkoutMessages()).toEqual([]);
    expect(uiStore.selectedCommitHash).toBe(HASH);
    await fireEvent.keyDown(badge, { key: 'Enter' });
    await answerDirty(false);
    expect(checkoutMessages()).toEqual([]);
  });

  it('double-clicking a tag label checks out the tag directly on a clean tree', async () => {
    const head = makeCommit('b'.repeat(40), 'latest', [HASH]);
    head.refs = [{ type: 'head', name: 'main' }];
    const tagged = makeCommit(HASH, 'older');
    tagged.refs = [{ type: 'tag', name: 'v1.0' }];
    commitStore.setData(makeGraphData([head, tagged]));
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: head.hash }];
    const { container } = renderCommitGraph();
    await tick();
    const badge = Array.from(container.querySelectorAll<HTMLElement>('.ref-badge'))
      .find(el => (el.textContent ?? '').includes('v1.0'))!;
    globalThis.__postedMessages = [];
    await fireEvent.dblClick(badge);
    await tick();
    await answerDirty(false);
    // By its full ref: `git checkout v1.0` would pick a branch named v1.0.
    expect(checkoutMessages()).toEqual([{ type: 'checkout', payload: { ref: 'refs/tags/v1.0', pullAfter: false } }]);
    expect(document.querySelector('.modal')).toBeNull();
  });

  it('double-clicking a tag label asks for confirmation when the tree is dirty', async () => {
    const head = makeCommit('b'.repeat(40), 'latest', [HASH]);
    head.refs = [{ type: 'head', name: 'main' }];
    const tagged = makeCommit(HASH, 'older');
    tagged.refs = [{ type: 'tag', name: 'v1.0' }];
    commitStore.setData(makeGraphData([head, tagged]));
    branchStore.branches = [{ name: 'main', current: true, ahead: 0, behind: 0, hash: head.hash }];
    const { container } = renderCommitGraph();
    await tick();
    const badge = Array.from(container.querySelectorAll<HTMLElement>('.ref-badge'))
      .find(el => (el.textContent ?? '').includes('v1.0'))!;
    globalThis.__postedMessages = [];
    await fireEvent.dblClick(badge);
    await tick();
    await answerDirty(true);
    expect(checkoutMessages()).toEqual([]);
    expect(document.querySelector('.modal')?.textContent).toMatch(/detached HEAD/i);
  });
});
