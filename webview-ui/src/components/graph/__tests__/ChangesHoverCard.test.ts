import { fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UNCOMMITTED_HASH, worktreeRowHash } from '../../../../../src/git/uncommitted';
import { HOVER_DELAY_MS } from '../../../lib/hover-delay';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { changesHover } from '../../../lib/stores/changes-hover.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import type { Commit } from '../../../lib/types';
import { makeCommit, makeGraphData, renderCommitGraph } from './CommitGraph.helpers';

const OTHER = worktreeRowHash('/home/me/pay');
const here = (over: object = {}): Commit =>
  ({ ...makeCommit(UNCOMMITTED_HASH, ''), uncommitted: { staged: 1, unstaged: 3, total: 3, modified: 2, added: 1, deleted: 0, ...over } });
const other: Commit = { ...makeCommit(OTHER, ''), uncommitted: {
  staged: 0, unstaged: 1, total: 1, modified: 0, added: 0, deleted: 1, worktree: { path: '/home/me/pay', isMain: false, head: 'h1', name: 'payment' },
} };
const texts = (selector: string) => [...document.querySelectorAll(selector)].map(el => el.textContent!.replace(/\s+/g, ' ').trim());

beforeEach(async () => {
  vi.useFakeTimers();
  uiStore.activeRepo = '/home/me/app';
  uiStore.homeDir = '/home/me';
  branchStore.branches = [{ name: 'main', current: true, hash: 'h1', ahead: 0, behind: 0 }];
  commitStore.setData(makeGraphData([here(), other, makeCommit('h1', 'first')]));
  renderCommitGraph();
  await tick();
});
afterEach(() => {
  changesHover.dismiss();
  branchStore.reset();
  uiStore.activeRepo = '';
  vi.useRealTimers();
});

const row = (hash: string) => document.querySelector<HTMLElement>(`.commit-row[data-hash="${hash}"]`)!;
async function hover(hash: string) {
  await fireEvent.mouseEnter(row(hash));
  vi.advanceTimersByTime(HOVER_DELAY_MS);
  await tick();
}

describe('ChangesHoverCard', () => {
  it('tells for the open worktree its branch and counts, and follows them', async () => {
    await hover(UNCOMMITTED_HASH);
    expect(texts('.changes-card .ref-name, .changes-card .path')).toEqual(['main']);
    expect(texts('.changes-card .counts > .line')).toEqual(['Changed files 3 M 2A 1', 'Staged 1Unstaged 3']);
    commitStore.replaceUncommittedRow(here({ staged: 0, unstaged: 7, total: 7, deleted: 4 }));
    await tick();
    expect(texts('.changes-card .counts > .line')).toEqual(['Changed files 7 M 2A 1D 4', 'Unstaged 7']);
  });

  it('tells for another worktree its own', async () => {
    await hover(OTHER);
    expect(texts('.changes-card .ref-name, .changes-card .path')).toEqual(['payment', '~/pay']);
    expect(texts('.changes-card .path .truncate')).toEqual(['~', '/pay']);
    expect(document.querySelector('.changes-card .badge-mark .codicon-worktree')).not.toBeNull();
    expect(texts('.changes-card .counts > .line')).toEqual(['Changed files 1 D 1', 'Unstaged 1']);
  });

  it('says that a branch is being rebased', async () => {
    commitStore.replaceUncommittedRow({ ...other, uncommitted: { ...other.uncommitted!, worktree: { ...other.uncommitted!.worktree!, state: 'rebase' } } });
    await hover(OTHER);
    expect(texts('.changes-card .place')).toEqual(['payment (rebasing)']);
  });

  it('shows at the text wherever on the row the mouse is', async () => {
    const text = row(OTHER).querySelector('.commit-subject')!;
    const at = new DOMRect(40, 60, 200, 20);
    vi.spyOn(text, 'getBoundingClientRect').mockReturnValue(at);
    await hover(OTHER);
    expect(changesHover.at).toEqual({ hash: OTHER, anchor: at });
    await fireEvent.mouseLeave(text);
    expect(changesHover.at).not.toBeNull();
  });

  it('goes when the mouse leaves the row, on a press, and with its row', async () => {
    await hover(OTHER);
    await fireEvent.mouseLeave(row(OTHER));
    expect(changesHover.at).toBeNull();
    await hover(OTHER);
    await fireEvent.pointerDown(row(OTHER));
    expect(changesHover.at).toBeNull();
    await fireEvent.mouseLeave(row(OTHER));
    await hover(OTHER);
    expect(changesHover.at).not.toBeNull();
    commitStore.setData(makeGraphData([here(), makeCommit('h1', 'first')]));
    await tick();
    expect(changesHover.at).toBeNull();
  });
});
