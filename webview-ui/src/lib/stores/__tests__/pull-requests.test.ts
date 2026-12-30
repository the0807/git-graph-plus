import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PlacedRequest } from '../../../../../src/pipelines/types';
import { applyStoreMessage } from '../../store-messages';
import { pullRequestStore } from '../pull-requests.svelte';

const request = (number: number, branch: string, change: Partial<PlacedRequest> = {}): PlacedRequest =>
  ({ remote: 'origin', branch, number: `#${number}`, title: 't', url: `https://x/${number}`, state: 'open', notes: [], hash: 'tip', ...change });
const list = (open: PlacedRequest[], searches = true) => applyStoreMessage({ type: 'pullRequestsData', payload: { open, searches } });
const answer = (branch: string, requests: PlacedRequest[] | null) => applyStoreMessage({ type: 'branchRequests', payload: { branches: [{ remote: 'origin', branch }], requests } });
const asked = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload: { branches: { branch: string }[] } })
  .filter(m => m.type === 'getBranchRequests').map(m => m.payload.branches.map(b => b.branch));
const want = (branch: string, hash = 'tip') => { pullRequestStore.want('origin', branch, hash); vi.advanceTimersByTime(500); };
const shown = (branch: string, hash = 'tip') => { const r = pullRequestStore.of('origin', branch, hash); return r && [r.number, r.state]; };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('asks once for a branch in view that has no open one, and again after a push', () => {
  want('pay');
  list([request(1, 'pay')]);
  want('pay');
  want('old');
  want('old');
  expect(asked()).toEqual([['old']]);
  want('old', 'next');
  expect(asked()).toHaveLength(2);
  // Without a login there is no one to ask.
  list([request(1, 'pay')], false);
  want('other');
  expect(asked()).toHaveLength(2);
});

it('shows an open one before a draft, and a merged or closed one only where the branch has nothing newer', () => {
  list([request(1, 'pay', { state: 'draft' }), request(2, 'pay')]);
  expect(shown('pay')).toEqual(['#2', 'open']);
  answer('old', [request(3, 'old', { state: 'merged' }), request(4, 'old', { state: 'draft' })]);
  expect(shown('old')).toEqual(['#4', 'draft']);
  answer('old', [request(3, 'old', { state: 'merged' })]);
  expect([shown('old'), shown('old', 'next')]).toEqual([['#3', 'merged'], null]);
  answer('old', [request(5, 'old', { state: 'closed' }), request(3, 'old', { state: 'merged' })]);
  expect(shown('old')).toEqual(['#3', 'merged']);
  answer('old', [request(5, 'old', { state: 'closed' })]);
  expect([shown('old'), shown('old', 'next')]).toEqual([['#5', 'closed'], null]);
});

it('keeps showing one that left the list until it is known what became of it', () => {
  list([request(1, 'pay')]);
  list([]);
  expect(shown('pay')).toEqual(['#1', 'open']);
  want('pay');
  expect(asked()).toEqual([['pay']]);
  answer('pay', null);
  expect(shown('pay')).toEqual(['#1', 'open']);
  answer('pay', [request(1, 'pay', { state: 'merged' })]);
  expect(shown('pay')).toEqual(['#1', 'merged']);
  // Closed, where nobody can be asked.
  list([request(2, 'x')], false);
  list([], false);
  expect(shown('x')).toBeNull();
});

it('asks again on a refresh, but not for a merged one', () => {
  list([]);
  for (const branch of ['none', 'done']) want(branch);
  answer('none', []);
  answer('done', [request(1, 'done', { state: 'merged' })]);
  pullRequestStore.retry();
  for (const branch of ['none', 'done']) want(branch);
  expect(asked()).toEqual([['none'], ['done'], ['none']]);
  // After a failure nothing more, until the next refresh.
  answer('none', null);
  want('other');
  expect(asked()).toHaveLength(3);
});
