import { describe, expect, it } from 'vitest';
import { RUNS_PER_PAGE } from '../api-pages';
import { RunList } from '../run-list';
import type { PipelineRun } from '../types';
import { run } from './run-fixture';

const page = (from: number, count = RUNS_PER_PAGE): PipelineRun[] => Array.from({ length: count }, (_, i) => run(from - i));
const ids = (list: RunList) => list.runs.map(r => Number(r.id));

describe('RunList', () => {
  it('adds the commits asked for by hash, each run once, the latest first', () => {
    const list = new RunList();
    list.update([{ runs: page(100), hasMore: true }], [run(3), run(100)]);
    expect(ids(list)).toHaveLength(51);
    expect(ids(list).at(0)).toBe(100);
    expect(ids(list).at(-1)).toBe(3);
    expect(list.hasMore).toBe(true);
  });

  it('keeps older pages while the first one moves on', () => {
    const list = new RunList();
    list.update([{ runs: page(100), hasMore: true }, { runs: page(50), hasMore: false }], []);
    expect([list.pages, list.runs.length, list.hasMore]).toEqual([2, 100, false]);
    list.update([{ runs: page(102), hasMore: true }], []);
    // Two new ones came in, so the two oldest are on the next page again.
    expect([ids(list)[0], ids(list).at(-1), list.pages, list.hasMore]).toEqual([102, 3, 2, true]);
  });

  it('starts over when too much is new to follow on', () => {
    const list = new RunList();
    list.update([{ runs: page(100), hasMore: true }, { runs: page(50), hasMore: false }], []);
    list.update([{ runs: page(500), hasMore: true }], [], { own: [run(3).hash] });
    expect([list.pages, list.runs.length, ids(list).slice(-2)]).toEqual([1, 51, [451, 3]]);
  });

  it('leaves one that waits for somebody as it was', () => {
    const list = new RunList();
    const held = run(1, { state: 'pending', finishedAt: null, onHold: 'manual' });
    list.update([{ runs: [run(2), held], hasMore: true }], []);
    expect([list.unheard([run(2)]), list.unheard([run(2)], true).map(r => r.id)]).toEqual([[], ['1']]);
    list.update([{ runs: [run(2)], hasMore: true }], []);
    expect(ids(list)).toEqual([2, 1]);
  });

  it('does not show a run as going on that it no longer hears of', () => {
    const list = new RunList();
    list.update([{ runs: [run(2), run(1, { state: 'running' })], hasMore: false }], []);
    expect(list.unheard([run(2)]).map(r => r.id)).toEqual(['1']);
    list.update([{ runs: [run(2)], hasMore: false }], []);
    expect(ids(list)).toEqual([2, 1]);
    list.update([{ runs: [run(2)], hasMore: false }], [], { asked: [run(1).hash] });
    expect(ids(list)).toEqual([2]);
  });
});
