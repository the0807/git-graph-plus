import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCommit } from '../../../__tests__/commit-fixture';
import { applyLog } from '../../apply-log';
import { commitStore } from '../../stores/commits.svelte';
import { graphViewStore } from '../../stores/graph-view';
import type { CommitGraphData } from '../../types';
import { FILL_LIMIT } from '../auto-load';
import { GraphFill, HOLD_MS } from '../graph-fill';

const log = (rows: number, currentLimit: number, more: Partial<CommitGraphData> = {}): CommitGraphData => ({
  commits: Array.from({ length: rows }, (_, i) => makeCommit(`h${i}`)),
  hasMore: true, currentLimit, ...more,
});

const request = vi.fn<(limit: number) => void>();
let fill: GraphFill;
const receive = (data: CommitGraphData) => fill.receive(data, filled => { applyLog(data, { filled }); });
const shown = () => commitStore.commits.length;

beforeEach(() => {
  vi.useFakeTimers();
  request.mockClear();
  fill = new GraphFill(request);
  graphViewStore.heightToFill = 600;
  receive(log(200, 200));
});
afterEach(() => { fill.drop(); vi.useRealTimers(); });

describe('GraphFill', () => {
  it('keeps the graph until the next one fills the view, and moves to it once', () => {
    expect([shown(), request.mock.calls.length]).toEqual([200, 0]);
    receive(log(2, 200, { viewOnly: true, simplifyGraph: true }));
    expect([shown(), commitStore.simplifyGraph]).toEqual([200, true]);
    receive(log(9, 400));
    expect(shown()).toBe(200);
    receive(log(90, 800));
    expect(request.mock.calls).toEqual([[400], [800]]);
    expect([shown(), graphViewStore.morph, commitStore.loadingMore]).toEqual([90, true, false]);
    vi.advanceTimersByTime(HOLD_MS);
    expect(shown()).toBe(90);
  });

  it('shows what there is when the rest takes long, then moves to the rest', () => {
    receive(log(2, 200, { viewOnly: true }));
    vi.advanceTimersByTime(HOLD_MS);
    expect([shown(), commitStore.loadingMore]).toEqual([2, true]);
    receive(log(90, 400));
    expect([shown(), graphViewStore.morph]).toEqual([90, true]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('shows what there is when the rest fails', () => {
    receive(log(2, 200, { viewOnly: true }));
    fill.fail();
    expect(shown()).toBe(2);
  });

  it('forgets the one kept back for a newer log', () => {
    receive(log(2, 200, { viewOnly: true }));
    receive(log(200, 200, { viewOnly: true }));
    vi.advanceTimersByTime(HOLD_MS);
    expect(shown()).toBe(200);
  });

  it.each([
    ['all of the history', log(2, 200, { hasMore: false })],
    ['a log loaded far down', log(2, FILL_LIMIT)],
    ['a log that a jump goes to', log(2, 200, { reveal: { hash: 'h1' } })],
  ])('shows %s at once', (_, data) => {
    receive(data);
    expect([shown(), request.mock.calls.length]).toEqual([2, 0]);
  });

  it('keeps nothing back without a view to fill', () => {
    graphViewStore.heightToFill = 0;
    receive(log(2, 200));
    expect([shown(), request.mock.calls.length]).toEqual([2, 0]);
  });
});
