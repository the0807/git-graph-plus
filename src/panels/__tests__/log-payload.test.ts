import { describe, it, expect } from 'vitest';
import { buildLogPayload, canSwapUncommittedRow, unhideCommit, type GraphView, type RawLog } from '../log-payload';
import type { Commit } from '../../git/types';
import { worktreeRows } from '../../git/worktree-rows';
import { worktreeRowHash } from '../../git/uncommitted';
import { commit as c } from '../../git/__tests__/commit-fixture';

// main: M merges feature (f2 <- f1) that forked at m1.
const merged = () => [c('M', ['m1', 'f2']), c('f2', ['f1']), c('f1', ['m1']), c('m1')];
const raw = (commits: Commit[], over: Partial<RawLog> = {}): RawLog =>
  ({ commits, branches: [], hasMore: false, remoteFilter: undefined, branchFilter: undefined, limit: 50, ...over });
const off = (): GraphView => ({ collapsed: new Set(), simplify: false, pinnedBranches: [], worktreeRows: [] });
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
    const xs = (p: typeof first) => p.payload.dots!.x;
    expect(xs(first)[0]).toBeLessThan(xs(first)[1]);
    expect(xs(pinned)[0]).toBeGreaterThan(xs(pinned)[1]);
    expect(pinned.payload.pinnedBranches).toEqual(['refs/heads/main']);
  });

  it('pins a branch together with its upstream', () => {
    const commits = [c('f', ['m1']), c('r2', ['m1'], [{ type: 'remote-branch', remote: 'origin', name: 'main' }]), c('m1', [], [{ type: 'branch', name: 'main' }])];
    const branch = { current: false, ahead: 0, behind: 0, hash: '' };
    const branches = [{ ...branch, name: 'main', upstream: 'origin/main' }, { ...branch, name: 'origin/main', remote: 'origin' }];
    const { payload } = buildLogPayload(raw(commits, { branches }), { ...off(), pinnedBranches: ['refs/heads/main'] }, null, noColor);
    const [f, r2, m1] = payload.dots!.x;
    expect(r2).toBe(m1);
    expect(f).toBeGreaterThan(r2);
  });

  it('keeps the unfiltered cache while a fold is on, and sends real parents', () => {
    const commits = merged();
    const { cache } = buildLogPayload(raw(commits), off(), null, noColor);
    const folded = buildLogPayload(raw(commits), { collapsed: new Set(['M']), simplify: false, pinnedBranches: [], worktreeRows: [] }, cache, noColor);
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
    const view: GraphView = { collapsed: new Set(['M']), simplify: false, pinnedBranches: [], worktreeRows: [] };
    unhideCommit(merged(), view, 'f1');
    expect([...view.collapsed]).toEqual([]);
  });

  it('leaves the view alone for a visible commit', () => {
    const view: GraphView = { collapsed: new Set(['M']), simplify: true, pinnedBranches: [], worktreeRows: [] };
    unhideCommit(merged(), view, 'M');
    expect(view).toEqual({ collapsed: new Set(['M']), simplify: true, pinnedBranches: [], worktreeRows: [] });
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

describe('the changes of other worktrees', () => {
  const rowsAt = (hash: string) => {
    const worktree = { path: '/a', hash, branch: 'a', detached: false, locked: false, prunable: false, isMain: false };
    return worktreeRows([{ worktree, changes: { staged: 0, unstaged: 1, files: [{ path: 'f', status: 'M' }] } }]);
  };
  const ROW = worktreeRowHash('/a');

  it('stand above their commit, with a dot of their own', () => {
    const commits = merged();
    const { payload } = buildLogPayload(raw(commits), { ...off(), worktreeRows: rowsAt('m1') }, null, noColor);
    expect(payload.commits.map(row => row.hash)).toEqual(['M', 'f2', 'f1', ROW, 'm1']);
    expect(payload.dots!.x).toHaveLength(5);
    expect(Object.entries(payload.dots!.marks).filter(([, { uncommitted }]) => uncommitted).map(([row]) => row)).toEqual(['3']);
    expect(commits).toHaveLength(4);
  });

  it('lay the graph out again only when a row comes, goes or moves', () => {
    const commits = merged();
    const first = buildLogPayload(raw(commits), { ...off(), worktreeRows: rowsAt('m1') }, null, noColor);
    expect(buildLogPayload(raw(commits), { ...off(), worktreeRows: rowsAt('m1') }, first.cache, noColor).cache).toBe(first.cache);
    expect(buildLogPayload(raw(commits), { ...off(), worktreeRows: rowsAt('M') }, first.cache, noColor).payload.commits[0].hash).toBe(ROW);
    expect(buildLogPayload(raw(commits), off(), first.cache, noColor).payload.commits).toHaveLength(4);
  });

  it('are hidden with their commit', () => {
    const { payload } = buildLogPayload(raw(merged()), { ...off(), collapsed: new Set(['M']), worktreeRows: rowsAt('f1') }, null, noColor);
    expect(payload.commits.map(row => row.hash)).toEqual(['M', 'm1']);
  });
});
