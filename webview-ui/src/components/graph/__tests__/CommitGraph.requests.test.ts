import { fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PlacedRequest, RequestState } from '../../../../../src/pipelines/types';
import { applyLog } from '../../../lib/apply-log';
import * as checkoutFlow from '../../../lib/checkout-flow';
import * as slide from '../../../lib/slide-beside';
import { applyStoreMessage } from '../../../lib/store-messages';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { pipelineStore } from '../../../lib/stores/pipelines.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { makeCommit, makeGraphData, renderCommitGraph } from './CommitGraph.helpers';

// The pull request on a branch's badge.

const request = (state: RequestState, change: Partial<PlacedRequest> = {}): PlacedRequest =>
  ({ remote: 'origin', branch: 'pay', number: '#12', title: 'Pay by card', url: 'https://x/12', state, notes: [], hash: 'h1', ...change });
const mark = () => document.querySelector<HTMLElement>('.commit-row .badge-request');
const opened = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload: unknown }).filter(m => m.type === 'openExternalUrl');
async function show(open: PlacedRequest[]) {
  applyStoreMessage({ type: 'pullRequestsData', payload: { open, searches: false } });
  await tick();
}

beforeEach(async () => {
  uiStore.dblClickCheckoutRefBadge = true;
  branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }];
  // Under another name there.
  branchStore.branches = [{ name: 'mine', current: false, hash: 'h1', ahead: 0, behind: 0, upstream: 'origin/pay' }];
  commitStore.setData(makeGraphData([{ ...makeCommit('h1', 'first'), refs: [{ type: 'branch', name: 'mine' }] }]));
  renderCommitGraph();
  await tick();
});
afterEach(() => {
  branchStore.reset();
  uiStore.showPullRequests = true;
  vi.restoreAllMocks();
});

it('says how it stands, by its icon and in words', async () => {
  expect(mark()).toBeNull();
  await show([request('open')]);
  expect(mark()!.getAttribute('aria-label')).toBe('#12 Pay by card');
  const icon = () => mark()!.querySelector('.codicon')!.classList[1];
  await show([request('draft')]);
  expect(icon()).toBe('codicon-git-pull-request-draft');
  // What is to be done comes first.
  await show([request('draft', { notes: ['changes-requested'] })]);
  expect(icon()).toBe('codicon-comment-unresolved');
  await show([request('draft', { notes: ['changes-requested', 'conflicts'] })]);
  expect(icon()).toBe('codicon-git-branch-conflicts');
  expect(mark()!.getAttribute('aria-label')).toBe('#12 Pay by card\nDraft · Changes requested · Has conflicts');
  uiStore.showPullRequests = false;
  await tick();
  expect(mark()).toBeNull();
});

it('says how the pipelines of its last commit went, unless it is over', async () => {
  const state = vi.spyOn(pipelineStore, 'stateOf').mockImplementation(hash => (hash === 'h1' ? 'failed' : null));
  await show([request('open', { notes: ['conflicts'] })]);
  expect(mark()!.getAttribute('aria-label')).toBe('#12 Pay by card\nHas conflicts\nPipelines: Failed');
  // Newer commits than here: nothing is known of them.
  await show([request('open', { hash: 'other' })]);
  expect(mark()!.getAttribute('aria-label')).toBe('#12 Pay by card');
  await show([request('merged')]);
  expect(mark()!.getAttribute('aria-label')).toBe('#12 Pay by card\nMerged');
  state.mockRestore();
});

it('opens it by a click, and neither selects the commit nor checks the branch out', async () => {
  const checkout = vi.spyOn(checkoutFlow, 'checkoutRefBadge').mockReturnValue(true);
  await show([request('open')]);
  await fireEvent.click(mark()!, { detail: 1 });
  await fireEvent.click(mark()!, { detail: 2 });
  await fireEvent.dblClick(mark()!);
  await fireEvent.keyDown(mark()!, { key: 'Enter' });
  expect(opened()).toEqual([{ type: 'openExternalUrl', payload: { url: 'https://x/12' } }]);
  expect(uiStore.selectedCommitHash).toBeNull();
  expect(checkout).not.toHaveBeenCalled();
});

it('leaves the message to the graph as that moves with a pull, and slides it when only the icon comes', async () => {
  const slides = vi.spyOn(slide, 'slideBeside').mockImplementation(() => {});
  await show([request('open')]);
  expect(slides).toHaveBeenCalledOnce();
  applyLog(makeGraphData([{ ...makeCommit('h2', 'second', ['h1']), refs: [{ type: 'branch', name: 'mine' }] }, makeCommit('h1', 'first')]));
  await tick();
  await show([request('open', { hash: 'h2' })]);
  slides.mockClear();
  // The branch is pulled: its badge takes the place of the remote's, icon and all.
  applyLog(makeGraphData([makeCommit('h2', 'second', ['h1']), { ...makeCommit('h1', 'first'), refs: [{ type: 'branch', name: 'mine' }] }]));
  await tick();
  expect(slides).not.toHaveBeenCalled();
  uiStore.showPullRequests = false;
  await tick();
  expect(slides).toHaveBeenCalled();
});
