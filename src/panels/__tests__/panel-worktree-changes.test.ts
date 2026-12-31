import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const config: Record<string, unknown> = {};
vi.mock('vscode', () => ({
  workspace: { getConfiguration: () => ({ get: (key: string, fallback: unknown) => config[key] ?? fallback }) },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
}));

import type { GitService } from '../../git/git-service';
import type { Commit, FileLines, RebaseInProgress, UncommittedChanges, WorktreeInfo } from '../../git/types';
import { worktreeRowHash } from '../../git/uncommitted';
import { AWAY_LOOK_MS, LOOK_MS, PanelWorktreeChanges, type WorktreeChangesHost } from '../panel-worktree-changes';

const worktree = (path: string, hash = 'c1', over: Partial<WorktreeInfo> = {}): WorktreeInfo =>
  ({ path, hash, branch: path.slice(1), detached: false, locked: false, prunable: false, isMain: false, ...over });
const main = worktree('/repo', 'c0', { isMain: true });
const edited = (count = 1): UncommittedChanges => ({ staged: 0, unstaged: count, files: Array.from({ length: count }, (_, i) => ({ path: `f${i}`, status: 'M' })) });
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('PanelWorktreeChanges', () => {
  let shown: string[][];
  let read: ReturnType<typeof vi.fn<(path: string) => Promise<UncommittedChanges>>>;
  let count: ReturnType<typeof vi.fn<(path: string) => Promise<FileLines[]>>>;
  let rebase: ReturnType<typeof vi.fn<(path: string) => Promise<RebaseInProgress | null>>>;
  let panel: { visible: boolean };
  let attention: { away: boolean };
  let post: ReturnType<typeof vi.fn<WorktreeChangesHost['post']>>;
  let changes: PanelWorktreeChanges;
  let realPath: (path: string) => Promise<string>;
  const names = (rows: readonly Commit[]) => rows.map(r => `${r.uncommitted!.worktree!.path}@${r.uncommitted!.worktree!.head}:${r.uncommitted!.unstaged}`);
  let set: string[][];
  let labels: string[][];
  let listed: WorktreeInfo[];

  beforeEach(() => {
    vi.useFakeTimers();
    for (const key of Object.keys(config)) delete config[key];
    shown = []; set = []; labels = []; listed = [];
    read = vi.fn(async () => edited());
    count = vi.fn(async () => []);
    rebase = vi.fn(async () => null);
    panel = { visible: true };
    attention = { away: false };
    post = vi.fn();
    realPath = async path => path;
    changes = new PanelWorktreeChanges({
      gitService: { rootPath: '/repo', worktreeList: async () => listed, repoHost: { realPath: (p: string) => realPath(p) } } as unknown as GitService,
      panel,
      attention,
      graph: { setWorktreeRows: rows => { set.push(names(rows)); }, showWorktreeRows: rows => { shown.push(names(rows)); labels.push(rows.map(r => r.uncommitted!.worktree!.name)); } },
      createGitService: path => ({ uncommittedChanges: () => read(path), uncommittedLines: () => count(path), rebaseInProgress: () => rebase(path) }) as unknown as GitService,
      abbrev: async ref => ref,
      post,
    } satisfies WorktreeChangesHost);
  });
  afterEach(() => { changes.dispose(); vi.useRealTimers(); });

  it('finds the other worktree that has a branch as git lists it now, never the open one or one that is gone', async () => {
    listed = [main, worktree('/a'), worktree('/gone', 'c1', { prunable: true })];
    expect((await changes.placeOf('a'))?.path).toBe('/a');
    for (const branch of ['repo', 'gone', '', 'none']) expect(await changes.placeOf(branch), branch).toBeNull();
  });

  it('reads the other worktrees, but not the open one or one that is gone', async () => {
    await changes.onWorktrees([main, worktree('/a'), worktree('/gone', 'c1', { prunable: true })]);
    await flush();
    expect(read.mock.calls).toEqual([['/a']]);
    expect(shown).toEqual([['/a@c1:1']]);
  });

  it('asks for a rebase only where there is a row without a branch', async () => {
    read.mockImplementation(async path => edited(path === '/clean' ? 0 : 1));
    rebase.mockResolvedValue({ branch: 'topic' });
    const detached = { branch: '', detached: true };
    await changes.onWorktrees([main, worktree('/a'), worktree('/clean', 'c1', detached), worktree('/b', 'c1', detached)]);
    await flush();
    expect(rebase.mock.calls).toEqual([['/b']]);
    expect(labels).toEqual([['a', 'topic']]);
  });

  it('knows the open one also when its folder was opened through a link', async () => {
    realPath = async () => '/private/repo';
    await changes.onWorktrees([worktree('/private/repo'), worktree('/a')]);
    await flush();
    expect(read.mock.calls).toEqual([['/a']]);
  });

  it('looks again while the graph is in view, and not without another worktree', async () => {
    await changes.onWorktrees([main, worktree('/a')]);
    await vi.advanceTimersByTimeAsync(LOOK_MS);
    expect(read).toHaveBeenCalledTimes(2);
    panel.visible = false;
    changes.onVisibility();
    await vi.advanceTimersByTimeAsync(LOOK_MS * 3);
    expect(read).toHaveBeenCalledTimes(2);
    panel.visible = true;
    changes.onVisibility();
    await flush();
    expect(read).toHaveBeenCalledTimes(3);
    await changes.onWorktrees([main]);
    await vi.advanceTimersByTimeAsync(LOOK_MS * 3);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('does not look each time the tab is shown in a row, but still at the usual time', async () => {
    await changes.onWorktrees([main, worktree('/a')]);
    await vi.advanceTimersByTimeAsync(1_000);
    for (const visible of [false, true, false, true]) {
      panel.visible = visible;
      changes.onVisibility();
      await flush();
    }
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(LOOK_MS - 1_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('does not look while another view is open, and at once when the graph is back', async () => {
    await changes.onWorktrees([main, worktree('/a')]);
    await flush();
    changes.setInView(false);
    await vi.advanceTimersByTimeAsync(LOOK_MS * 3);
    await changes.onWorktrees([main, worktree('/a')]);
    await flush();
    expect(read).toHaveBeenCalledTimes(1);
    changes.setInView(true);
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(LOOK_MS);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('looks less often while the user is in another app, and at once when they are back', async () => {
    attention.away = true;
    await changes.onWorktrees([main, worktree('/a')]);
    await vi.advanceTimersByTimeAsync(AWAY_LOOK_MS - 1);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(LOOK_MS);
    attention.away = false;
    changes.onWindowFocus();
    await flush();
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('rests longer after a look that took long', async () => {
    read.mockImplementation(() => new Promise(r => { setTimeout(() => r(edited()), 5_000); }));
    await changes.onWorktrees([main, worktree('/a')]);
    await vi.advanceTimersByTimeAsync(5_000 + 49_000);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('only looks on a refresh with autoRefresh off, and not at all with its own setting off', async () => {
    config.autoRefresh = false;
    await changes.onWorktrees([main, worktree('/a')]);
    await vi.advanceTimersByTimeAsync(LOOK_MS * 3);
    expect(read).toHaveBeenCalledTimes(1);
    config.showWorktreeChanges = false;
    changes.onSettingChanged();
    expect(shown.at(-1)).toEqual([]);
    await changes.onWorktrees([main, worktree('/a')]);
    await flush();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('reads two worktrees at a time, and starts no more once the panel left the repository', async () => {
    const ends: Array<() => void> = [];
    read.mockImplementation(() => new Promise(resolve => { ends.push(() => resolve(edited())); }));
    await changes.onWorktrees([main, ...['/a', '/b', '/c', '/d'].map(path => worktree(path))]);
    await flush();
    expect(read.mock.calls.flat()).toEqual(['/a', '/b']);
    ends[1]();
    await flush();
    expect(read.mock.calls.flat()).toEqual(['/a', '/b', '/c']);
    changes.reset();
    ends[0](); ends[2]();
    await flush();
    expect(read.mock.calls.flat()).toEqual(['/a', '/b', '/c']);
    expect(shown).toEqual([]);
  });

  it('moves a row along with its worktree at once, and drops it with the worktree', async () => {
    await changes.onWorktrees([main, worktree('/a')]);
    await flush();
    await changes.onWorktrees([main, worktree('/a', 'c2')]);
    expect(set.at(-1)).toEqual(['/a@c2:1']);
    await changes.onWorktrees([main]);
    expect(set.at(-1)).toEqual([]);
  });

  it('drops what it read of a commit the worktree has left, and reads again', async () => {
    let finish!: (changes: UncommittedChanges) => void;
    read.mockImplementationOnce(() => new Promise(r => { finish = r; })).mockResolvedValue(edited(0));
    await changes.onWorktrees([main, worktree('/a')]);
    await changes.onWorktrees([main, worktree('/a', 'c2')]);
    finish(edited(3));
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(shown.flat()).toEqual([]);
  });

  it('ignores an answer for a repository the panel has left', async () => {
    let finish!: (changes: UncommittedChanges) => void;
    read.mockImplementationOnce(() => new Promise(r => { finish = r; }));
    await changes.onWorktrees([main, worktree('/a')]);
    changes.reset();
    finish(edited());
    await flush();
    expect(shown).toEqual([]);
  });

  it('shows the others when one cannot be read', async () => {
    read.mockImplementation(async (path) => { if (path === '/bad') throw new Error('no'); return edited(); });
    await changes.onWorktrees([main, worktree('/bad'), worktree('/a')]);
    await flush();
    expect(shown).toEqual([['/a@c1:1']]);
  });

  it('sends the files of the row in the details panel at each look, then their lines', async () => {
    await changes.onWorktrees([main, worktree('/a')]);
    await flush();
    changes.onViewed(worktreeRowHash('/a'));
    await vi.advanceTimersByTimeAsync(LOOK_MS);
    const hash = worktreeRowHash('/a');
    expect(post.mock.calls).toEqual([
      [{ type: 'commitDiffData', payload: { hash, files: edited().files } }],
      [{ type: 'fileLinesData', payload: { hash, lines: [] } }],
    ]);
    changes.onViewed('abc');
    await vi.advanceTimersByTimeAsync(LOOK_MS);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('goes on looking when the lines cannot be counted, and drops those of a row left meanwhile', async () => {
    await changes.onWorktrees([main, worktree('/a')]);
    await flush();
    changes.onViewed(worktreeRowHash('/a'));
    count.mockRejectedValueOnce(new Error('no'));
    await vi.advanceTimersByTimeAsync(LOOK_MS);
    let release!: (lines: FileLines[]) => void;
    count.mockImplementationOnce(() => new Promise(r => { release = r; }));
    await vi.advanceTimersByTimeAsync(LOOK_MS);
    expect(count).toHaveBeenCalledTimes(2);
    changes.onViewed('abc');
    release([]);
    await flush();
    expect(post.mock.calls.map(([m]) => m.type)).toEqual(['commitDiffData', 'commitDiffData']);
  });

  it('gives a place only for a worktree git listed', async () => {
    await changes.onWorktrees([main, worktree('/a')]);
    expect(changes.place(worktreeRowHash('/a')).worktree.path).toBe('/a');
    expect(() => changes.place(worktreeRowHash('/etc'))).toThrow();
    expect(() => changes.place(worktreeRowHash('/a')).resolveRepoRelativePath('../x', 'openFile')).toThrow(/escapes/);
  });
});
