import { describe, it, expect } from 'vitest';
import { buildLogPayload, canSwapUncommittedRow, unhideCommit, type GraphView, type RawLog } from '../log-payload';
import type { Commit } from '../../git/types';
import { commit as c } from '../../git/__tests__/commit-fixture';

// main: M merges feature (f2 <- f1) that forked at m1.
const merged = () => [c('M', ['m1', 'f2']), c('f2', ['f1']), c('f1', ['m1']), c('m1')];
const raw = (commits: Commit[], over: Partial<RawLog> = {}): RawLog =>
  ({ commits, branches: [], hasMore: false, remoteFilter: undefined, branchFilter: undefined, limit: 50, ...over });
const off = (): GraphView => ({ collapsed: new Set(), simplify: false, pinnedBranches: [] });
const noColor = () => undefined;

describe('buildLogPayload', () => {
  it('reuses the cached layout for the same unfiltered commits', () => {
    const commits = merged();
    const first = buildLogPayload(raw(commits), off(), null, noColor);
    expect(first.cache?.raw).toBe(commits);
    const second = buildLogPayload(raw(commits), off(), first.cache, noColor);
    expect(second.cache).toBe(first.cache);
    expect(second.payload.paths).toBe(first.payload.paths);
  });

  it('lays the same commits out again when the pinned branches change', () => {
    const commits = [c('f', ['m1'], [{ type: 'branch', name: 'feat' }]), c('m2', ['m1'], [{ type: 'branch', name: 'main' }]), c('m1')];
    const first = buildLogPayload(raw(commits), off(), null, noColor);
    const pinned = buildLogPayload(raw(commits), { ...off(), pinnedBranches: ['refs/heads/main'] }, first.cache, noColor);
    const xs = (p: typeof first) => p.payload.dots!.map(d => d.center.x);
    expect(xs(first)[0]).toBeLessThan(xs(first)[1]);
    expect(xs(pinned)[0]).toBeGreaterThan(xs(pinned)[1]);
    expect(pinned.payload.pinnedBranches).toEqual(['refs/heads/main']);
  });

  it('pins a branch together with its upstream', () => {
    const commits = [c('f', ['m1']), c('r2', ['m1'], [{ type: 'remote-branch', remote: 'origin', name: 'main' }]), c('m1', [], [{ type: 'branch', name: 'main' }])];
    const branch = { current: false, ahead: 0, behind: 0, hash: '' };
    const branches = [{ ...branch, name: 'main', upstream: 'origin/main' }, { ...branch, name: 'origin/main', remote: 'origin' }];
    const { payload } = buildLogPayload(raw(commits, { branches }), { ...off(), pinnedBranches: ['refs/heads/main'] }, null, noColor);
    const [f, r2, m1] = payload.dots!.map(d => d.center.x);
    expect(r2).toBe(m1);
    expect(f).toBeGreaterThan(r2);
  });

  it('keeps the unfiltered cache while a fold is on, and sends real parents', () => {
    const commits = merged();
    const { cache } = buildLogPayload(raw(commits), off(), null, noColor);
    const folded = buildLogPayload(raw(commits), { collapsed: new Set(['M']), simplify: false, pinnedBranches: [] }, cache, noColor);
    expect(folded.cache).toBe(cache);
    expect(folded.payload.commits.map(x => x.hash)).toEqual(['M', 'm1']);
    expect(folded.payload.commits[0]).toBe(commits[0]);
    expect(folded.payload.hiddenHashes).toEqual(expect.arrayContaining(['f1', 'f2']));
    expect(folded.payload.collapsedCount).toEqual({ M: 2 });
  });

  it('sends an empty branch filter as [] and marks a view-only re-render', () => {
    const { payload } = buildLogPayload(raw([], { limit: 7 }), off(), null, noColor, true);
    expect(payload).toMatchObject({ commits: [], paths: [], branches: [], currentLimit: 7, viewOnly: true });
  });
});

describe('unhideCommit', () => {
  it('expands the fold that hides the commit', () => {
    const view: GraphView = { collapsed: new Set(['M']), simplify: false, pinnedBranches: [] };
    unhideCommit(merged(), view, 'f1');
    expect([...view.collapsed]).toEqual([]);
  });

  it('leaves the view alone for a visible commit', () => {
    const view: GraphView = { collapsed: new Set(['M']), simplify: true, pinnedBranches: [] };
    unhideCommit(merged(), view, 'M');
    expect(view).toEqual({ collapsed: new Set(['M']), simplify: true, pinnedBranches: [] });
  });
});

describe('canSwapUncommittedRow', () => {
  const want = { limit: 50, remoteFilter: undefined, branchFilter: undefined };

  it('holds for the loaded window and filters, an absent filter matching an empty one', () => {
    expect(canSwapUncommittedRow(raw([]), want)).toBe(true);
    expect(canSwapUncommittedRow(raw([], { branchFilter: [] }), want)).toBe(true);
    expect(canSwapUncommittedRow(raw([], { branchFilter: ['a', 'b'] }), { ...want, branchFilter: ['a', 'b'] })).toBe(true);
  });

  it('fails with no log, another window or other filters', () => {
    expect(canSwapUncommittedRow(null, want)).toBe(false);
    expect(canSwapUncommittedRow(raw([], { limit: 100 }), want)).toBe(false);
    expect(canSwapUncommittedRow(raw([], { remoteFilter: ['origin'] }), want)).toBe(false);
    expect(canSwapUncommittedRow(raw([], { branchFilter: ['a', 'b'] }), { ...want, branchFilter: ['b', 'a'] })).toBe(false);
  });
});
