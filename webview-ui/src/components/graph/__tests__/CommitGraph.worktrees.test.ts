import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { worktreeRowHash } from '../../../../../src/git/uncommitted';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import type { Commit, WorktreeRow } from '../../../lib/types';
import { settle } from '../../../__tests__/host-reply';
import ModalHost from '../../modals/ModalHost.svelte';
import { doubleClick, makeCommit, makeGraphData, renderCommitGraph } from './CommitGraph.helpers';

const ROW = worktreeRowHash('/home/me/repo-login');
const worktree = (over: Partial<WorktreeRow> = {}): WorktreeRow =>
  ({ path: '/home/me/repo-login', isMain: false, head: 'h2', name: 'feature/login', ...over });
const row = (over: Partial<WorktreeRow> = {}, unstaged = 2): Commit =>
  ({ ...makeCommit(ROW, 'Uncommitted changes (3)'), uncommitted: { staged: 1, unstaged, total: unstaged + 1, modified: unstaged, added: 1, deleted: 0, worktree: worktree(over) } });
const posted = (type: string) => globalThis.__postedMessages.map(m => m.data as { type: string; payload?: unknown }).filter(m => m.type === type);

async function renderGraph(over: Partial<WorktreeRow> = {}) {
  commitStore.setData(makeGraphData([makeCommit('h1', 'first', ['h2']), row(over), makeCommit('h2', 'second', ['h3']), makeCommit('h3', 'third')]));
  const { container } = renderCommitGraph();
  await tick();
  globalThis.__postedMessages = [];
  return Array.from(container.querySelectorAll<HTMLElement>('.commit-row'));
}

beforeEach(() => {
  uiStore.autoLoadHistory = false;
  uiStore.exitMultiSelect();
  uiStore.selectedCommitHash = null;
  render(ModalHost, { flowConfig: null });
});

describe('the row of another worktree', () => {
  it('names its branch after the name of the row, with a house for the main one', async () => {
    const [, changes, commit] = await renderGraph();
    expect(changes.querySelector('.commit-subject')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Uncommitted Changes feature/login 3');
    expect(changes.querySelector('.codicon-worktree')!.getAttribute('aria-label')).toBe('Worktree feature/login');
    expect(commit.querySelector('.worktree-icon')).toBeNull();
    const [, main] = await renderGraph({ isMain: true });
    expect(main.querySelector('.codicon-home')).not.toBeNull();
  });

  it('says why it has no branch', async () => {
    const said = async (state: WorktreeRow['state']) => {
      const changes = (await renderGraph({ state }))[1];
      return [changes.querySelector('.worktree .truncate')!.textContent, changes.querySelector('.codicon-worktree')!.getAttribute('aria-label')];
    };
    expect(await said('rebase')).toEqual(['feature/login (rebasing)', 'Worktree feature/login (rebasing)']);
    expect(await said('detached')).toEqual(['feature/login (detached)', 'Worktree feature/login (detached)']);
  });

  it('is selected with a click, and opens its worktree with a double click', async () => {
    const [, changes] = await renderGraph();
    await fireEvent.click(changes);
    await settle();
    expect(uiStore.selectedCommitHash).toBe(ROW);
    await doubleClick(changes);
    expect(posted('openWorktreeInNewWindow')).toEqual([{ type: 'openWorktreeInNewWindow', payload: { path: '/home/me/repo-login' } }]);
    expect(posted('checkDirty')).toEqual([]);
  });

  it('joins no selection of commits', async () => {
    const [first, changes, , last] = await renderGraph();
    await fireEvent.click(first);
    await settle();
    await fireEvent.click(changes, { ctrlKey: true });
    expect(uiStore.selectedCommitHashes).not.toContain(ROW);
    await fireEvent.click(last, { shiftKey: true });
    expect(uiStore.selectedCommitHashes).not.toContain(ROW);
    expect(uiStore.selectedCommitHashes).toHaveLength(3);
  });

  it('has a menu to open the worktree and copy its path', async () => {
    const [, changes] = await renderGraph();
    await fireEvent.contextMenu(changes);
    await tick();
    expect(screen.getByText('Copy Path')).toBeTruthy();
    await fireEvent.click(screen.getByText('Open Worktree'));
    expect(posted('openWorktreeInNewWindow')).toHaveLength(1);
  });

  it('takes new counts in place', async () => {
    await renderGraph();
    commitStore.replaceUncommittedRow(row({}, 9));
    expect(commitStore.commits.map(c => c.uncommitted?.unstaged)).toEqual([undefined, 9, undefined, undefined]);
  });
});
