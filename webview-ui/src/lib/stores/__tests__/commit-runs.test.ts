import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import { ready } from '../../../__tests__/pipelines-fixture';
import { applyStoreMessage } from '../../store-messages';
import { pipelineStore } from '../pipelines.svelte';
import { uiStore } from '../ui.svelte';

const hash = (n: number) => n.toString(16).padStart(40, '0');
const sentMessages = (type: string) => globalThis.__postedMessages.map(m => m.data as { type: string; payload: { hashes: string[] } }).filter(m => m.type === type);
const asked = () => sentMessages('getCommitPipelines').map(m => m.payload.hashes);
const answer = (hashes: string[], runs: ReturnType<typeof run>[] | null, remote = 'origin') =>
  applyStoreMessage({ type: 'commitPipelines', payload: { remote, hashes, runs } });

beforeEach(() => {
  vi.useFakeTimers();
  pipelineStore.receive(ready([run(1, { hash: hash(1) })], { hasMore: true }));
});
afterEach(() => { vi.useRealTimers(); });

describe('runs of older commits', () => {
  it('asks for the drawn commits together, once scrolling pauses', () => {
    const scrolledAway = pipelineStore.commits.want('origin', hash(2));
    vi.advanceTimersByTime(200);
    scrolledAway();
    pipelineStore.commits.want('origin', hash(3));
    pipelineStore.commits.want('origin', hash(4));
    vi.advanceTimersByTime(200);
    expect(asked()).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(asked()).toEqual([[hash(3), hash(4)]]);
    pipelineStore.commits.want('origin', hash(3));
    vi.advanceTimersByTime(1000);
    expect(asked()).toHaveLength(1);
  });

  it('shows all runs of a commit the list has only some of', () => {
    expect(pipelineStore.searches(hash(1))).toBe('origin');
    answer([hash(1)], [run(1, { hash: hash(1) }), run(0, { hash: hash(1), workflow: '2', state: 'failed' })]);
    expect(pipelineStore.stateOf(hash(1))).toBe('failed');
    expect(pipelineStore.runsOf(hash(1)).map(r => r.id)).toEqual(['1', '0']);
    pipelineStore.open(hash(1));
    expect([pipelineStore.selectedRunId, pipelineStore.opening]).toEqual(['0', true]);
  });

  it('remembers what the list said when it no longer goes back that far', () => {
    answer([hash(1)], [run(1, { hash: hash(1), state: 'failed' })]);
    pipelineStore.receive(ready([run(1, { hash: hash(1), state: 'passed' })], { hasMore: true }));
    pipelineStore.receive(ready([run(5)], { hasMore: true }));
    expect(pipelineStore.stateOf(hash(1))).toBe('passed');
  });

  it('answers only for newer commits while the rest of the first page is on its way', () => {
    pipelineStore.receive(ready([run(1, { hash: hash(1) })], { coveredFrom: '2026-01-01T00:00:00Z' }));
    // In another time zone: an hour before, and a second after.
    expect(['2026-01-01T08:00:00+09:00', '2026-01-01T09:00:01+09:00'].map(at => pipelineStore.covers(at))).toEqual([false, true]);
    expect(pipelineStore.searches(hash(2))).toBeNull();
    pipelineStore.receive(ready([run(1, { hash: hash(1) })], { hasMore: true }));
    expect(pipelineStore.covers('2020-01-01T00:00:00Z')).toBe(true);
  });

  it('asks for a tall screen in parts', () => {
    for (let n = 100; n < 230; n++) pipelineStore.commits.want('origin', hash(n));
    vi.advanceTimersByTime(500);
    expect(asked().map(h => h.length)).toEqual([100, 30]);
  });

  it('shows them, but the list knows better', () => {
    answer([hash(1), hash(3)], [run(1, { hash: hash(1), state: 'failed' }), run(9, { hash: hash(3), state: 'failed' })]);
    expect([1, 3, 4].map(n => pipelineStore.stateOf(hash(n)))).toEqual(['passed', 'failed', null]);
    expect(pipelineStore.runsOf(hash(3)).map(r => r.id)).toEqual(['9']);
  });

  it('asks only where there may be some to find', () => {
    expect([hash(2), 'UNCOMMITTED'].map(h => pipelineStore.searches(h))).toEqual(['origin', null]);
    pipelineStore.receive(ready([run(1)], { hasMore: false }));
    expect(pipelineStore.searches(hash(2))).toBeNull();
    const login = { canSignIn: true, canRunInTerminal: true, cli: { name: 'gh', installed: false, install: null, login: 'x' } } as const;
    pipelineStore.receive(ready([run(1)], { hasMore: true, login }));
    expect(pipelineStore.searches(hash(2))).toBeNull();
  });

  it('stops after a failure until the next refresh, which also looks again at what can have changed', () => {
    const want = (n: number) => { pipelineStore.commits.want('origin', hash(n)); vi.advanceTimersByTime(500); };
    [2, 3].forEach(want);
    answer([hash(2)], [run(8, { hash: hash(2), state: 'running', finishedAt: null })]);
    answer([hash(3)], null);
    want(4);
    expect(asked()).toHaveLength(2);
    answer([hash(5)], []);
    pipelineStore.commits.retry();
    [2, 3, 4, 5].forEach(want);
    expect(asked().slice(2)).toEqual([[hash(2)], [hash(3)], [hash(4)], [hash(5)]]);
    expect(pipelineStore.stateOf(hash(2))).toBe('running');
  });

  it('asks again on a refresh for what was never answered', () => {
    const want = () => { pipelineStore.commits.want('origin', hash(2)); vi.advanceTimersByTime(500); };
    want();
    want();
    expect(asked()).toHaveLength(1);
    pipelineStore.commits.retry();
    want();
    expect(asked()).toHaveLength(2);
  });

  it('forgets them with another remote, whose answers may still come', () => {
    answer([hash(3)], [run(9, { hash: hash(3) })]);
    pipelineStore.receive({ ...ready([run(1)], { hasMore: true }), remote: 'fork' });
    expect(pipelineStore.stateOf(hash(3))).toBeNull();
    answer([hash(3)], [run(9, { hash: hash(3) })]);
    expect(pipelineStore.stateOf(hash(3))).toBeNull();
  });

  it('has the host add an opened one to the list', () => {
    answer([hash(3)], [run(9, { hash: hash(3) })]);
    pipelineStore.open(hash(3));
    expect(sentMessages('getPipelines').map(m => m.payload)).toEqual([{ hash: hash(3) }]);
    expect([uiStore.viewMode, pipelineStore.selectedRunId, pipelineStore.opening]).toEqual(['pipelines', '9', true]);
    pipelineStore.receive(ready([run(1), run(9, { hash: hash(3) })], { hasMore: true }));
    expect(pipelineStore.opening).toBe(false);
  });
});
