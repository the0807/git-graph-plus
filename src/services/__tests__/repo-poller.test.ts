import { writeFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commit, createTempRepo, runGit, type TempRepo } from '../../git/__tests__/integration/helpers';
import { setRepoHostSource } from '../../git/current-host';
import { localRepoHost } from '../../git/local-repo-host';
import type { RepoHost } from '../../git/repo-host';
import type { RepoChange } from '../../git/types';
import { setLogSink } from '../../utils/log';
import { POLL_MS, readRepoState, RepoPoller } from '../repo-poller';

vi.mock('vscode', () => ({}));

describe('readRepoState', () => {
  let repo: TempRepo;
  beforeEach(() => {
    repo = createTempRepo();
    commit(repo.path, 'one');
  });
  afterEach(() => repo.cleanup());

  const read = (refsOnly = false) => readRepoState(localRepoHost, repo.path, refsOnly);
  const git = (...args: string[]) => runGit(repo.path, args);
  const write = (name: string, text: string) => writeFileSync(join(repo.path, name), text);
  /** The parts that `change` makes differ. */
  const changedBy = async (change: () => unknown) => {
    const before = await read();
    change();
    const after = await read();
    return (['refs', 'operation', 'status'] as const).filter(part => before[part] !== after[part]);
  };

  it('is the same while nothing changes', async () => {
    write('new.txt', 'a');
    expect(await changedBy(() => {})).toEqual([]);
  });

  it('tells a new commit, branch, tag, checkout, worktree and setting from the refs', async () => {
    expect(await changedBy(() => commit(repo.path, 'two'))).toEqual(['refs']);
    expect(await changedBy(() => git('branch', 'x'))).toEqual(['refs']);
    expect(await changedBy(() => git('tag', 'v1'))).toEqual(['refs']);
    expect(await changedBy(() => git('checkout', '-q', 'x'))).toEqual(['refs']);
    expect(await changedBy(() => git('checkout', '-q', '--detach'))).toEqual(['refs']);
    expect(await changedBy(() => git('worktree', 'add', '-q', join(repo.path, '.git', 'wt')))).toEqual(['refs']);
    expect(await changedBy(() => git('remote', 'add', 'origin', 'https://example.com/a.git'))).toEqual(['refs']);
  });

  it('tells a stash, also one dropped from the middle', async () => {
    const stash = (text: string) => { write('s.txt', text); git('stash', 'push', '-q', '-u', '-m', text); };
    expect(await changedBy(() => stash('a'))).toContain('refs');
    stash('b');
    expect(await changedBy(() => git('stash', 'drop', '-q', 'stash@{1}'))).toEqual(['refs']);
  });

  it('tells a changed file from the status', async () => {
    expect(await changedBy(() => write('new.txt', 'a'))).toEqual(['status']);
    expect(await changedBy(() => git('add', 'new.txt'))).toEqual(['status']);
  });

  it('tells a merge that started and ended', async () => {
    git('checkout', '-q', '-b', 'side');
    commit(repo.path, 'side');
    git('checkout', '-q', 'main');
    expect(await changedBy(() => git('merge', '--no-ff', '--no-commit', 'side'))).toContain('operation');
    expect(await changedBy(() => git('merge', '--abort'))).toContain('operation');
  });

  it('tells a bisect that only started from the refs', async () => {
    expect(await changedBy(() => git('bisect', 'start'))).toEqual(['refs']);
    expect(await changedBy(() => git('bisect', 'reset'))).toEqual(['refs']);
  });

  it('does not ask for the status when only the refs matter', async () => {
    const runs: string[] = [];
    const host: RepoHost = { ...localRepoHost, runGit: (args, run) => { runs.push(args[0]); return localRepoHost.runGit(args, run); } };
    await readRepoState(host, repo.path, true);
    expect(runs.sort()).toEqual(['for-each-ref', 'worktree']);
  });
});

describe('RepoPoller', () => {
  /** What the server answers with. */
  const server = { refs: 'a', status: '', took: 0, error: null as Error | null, checks: 0 };
  const changes: RepoChange[] = [];
  const logs: string[] = [];
  let poller: RepoPoller | null = null;
  const view = { visible: true, listeners: new Set<() => void>() };
  const show = (visible: boolean) => { view.visible = visible; for (const listener of view.listeners) listener(); };
  const visibility = {
    get visible() { return view.visible; },
    onChange: (listener: () => void) => { view.listeners.add(listener); return { dispose: () => { view.listeners.delete(listener); } }; },
  };
  const host = {
    ...localRepoHost, id: 'ssh:1',
    gitDirs: async () => ({ gitDir: '/r/.git', commonDir: '/r/.git' }),
    stat: async () => null,
    runGit: async ([command]: string[]) => {
      if (command === 'worktree') return '';
      const answer = command === 'status' ? server.status : server.refs;
      if (command === 'for-each-ref') server.checks++;
      if (server.took) await new Promise(resolve => setTimeout(resolve, server.took));
      if (server.error) throw server.error;
      return answer;
    },
  } as RepoHost;
  const start = async (options = {}) => {
    poller = new RepoPoller('/r', what => changes.push(what), { visibility, ...options });
    await vi.advanceTimersByTimeAsync(0);
    return poller;
  };
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  beforeEach(() => {
    vi.useFakeTimers();
    setLogSink(line => logs.push(line));
    setRepoHostSource(() => host);
    Object.assign(server, { refs: 'a', status: '', took: 0, error: null, checks: 0 });
    Object.assign(view, { visible: true });
    changes.length = logs.length = 0;
  });
  afterEach(() => {
    poller?.dispose();
    expect(view.listeners.size).toBe(0);
    vi.useRealTimers();
    setRepoHostSource(() => localRepoHost);
    setLogSink(null);
  });

  it('says what changed, and nothing for the first look or when nothing did', async () => {
    await start();
    await pass(POLL_MS * 2);
    expect(server.checks).toBe(3);
    expect(changes).toEqual([]);
    server.status = '?? x';
    await pass(POLL_MS);
    server.refs = 'b';
    server.status = '';
    await pass(POLL_MS * 2);
    expect(changes).toEqual(['status', 'refs']);
  });

  it('does not report what the panel did itself, but a file that changed meanwhile', async () => {
    const watcher = await start();
    server.refs = 'b';
    server.status = '?? x';
    watcher.suppress();
    await pass(0);
    expect(changes).toEqual(['status']);
    server.refs = 'c';
    await pass(POLL_MS);
    expect(changes).toEqual(['status', 'refs']);
  });

  it('leaves the server alone while another one looks, and tells what it missed', async () => {
    let covered = true;
    await start({ covered: () => covered });
    await pass(POLL_MS * 3);
    expect(server.checks).toBe(0);
    covered = false;
    await pass(POLL_MS);
    expect(changes).toEqual(['refs']);
    await pass(POLL_MS);
    covered = true;
    await pass(POLL_MS);
    covered = false;
    await pass(POLL_MS);
    expect(changes).toEqual(['refs']);
    expect(server.checks).toBe(3);
  });

  it('does not report it either when a check was under way', async () => {
    server.took = 100;
    const watcher = await start();
    await pass(100 + POLL_MS);
    // Reads the refs as they were before.
    expect(server.checks).toBe(2);
    server.refs = 'b';
    watcher.suppress();
    await pass(300);
    expect(server.checks).toBe(3);
    expect(changes).toEqual([]);
    server.refs = 'c';
    await pass(POLL_MS + 200);
    expect(changes).toEqual(['refs']);
  });

  it('stops while hidden and looks at once when shown', async () => {
    await start();
    show(false);
    server.refs = 'b';
    await pass(POLL_MS * 5);
    expect(server.checks).toBe(1);
    show(true);
    await pass(0);
    expect(changes).toEqual(['refs']);
  });

  it('does not take for its own what changes after an operation that ended while hidden', async () => {
    const watcher = await start();
    show(false);
    server.refs = 'b';
    watcher.suppress();
    await pass(POLL_MS * 5);
    // One look, for what the operation did.
    expect(server.checks).toBe(2);
    server.refs = 'c';
    show(true);
    await pass(0);
    expect(changes).toEqual(['refs']);
  });

  it('nor when that look failed, or automatic refresh was off', async () => {
    const watcher = await start();
    show(false);
    server.error = new Error('gone');
    watcher.suppress();
    await pass(POLL_MS * 20);
    expect(server.checks).toBe(2);
    server.error = null;
    server.refs = 'b';
    show(true);
    await pass(1);
    expect(changes).toEqual(['refs']);

    watcher.enabled = false;
    watcher.suppress();
    server.refs = 'c';
    watcher.enabled = true;
    await pass(1);
    expect(changes).toEqual(['refs', 'refs']);
  });

  it('stops while automatic refresh is off, and once disposed', async () => {
    const watcher = new RepoPoller('/r', what => changes.push(what), { visibility });
    poller = watcher;
    watcher.enabled = false;
    await pass(POLL_MS * 2);
    expect(server.checks).toBe(0);
    watcher.enabled = true;
    await pass(0);
    expect(server.checks).toBe(1);
    server.refs = 'b';
    server.took = 100;
    await pass(POLL_MS + 50);
    watcher.dispose();
    await pass(POLL_MS * 5);
    expect(server.checks).toBe(2);
    expect(changes).toEqual([]);
  });

  it('waits for a slow check, then ten times as long as it took, up to a minute', async () => {
    server.took = 2_000;
    await start();
    show(false);
    show(true);
    expect(server.checks).toBe(1);
    // The one asked for meanwhile comes right after.
    await pass(2_100);
    expect(server.checks).toBe(2);
    await pass(2_000 + 19_000);
    expect(server.checks).toBe(2);
    await pass(1_000);
    expect(server.checks).toBe(3);
    server.took = 30_000;
    await pass(2_000 + 20_000);
    expect(server.checks).toBe(4);
    await pass(30_000 + 59_000);
    expect(server.checks).toBe(4);
    await pass(1_000);
    expect(server.checks).toBe(5);
  });

  it('keeps trying after a failure, less often, and reports once it can look again', async () => {
    await start();
    server.error = new Error('gone');
    await pass(POLL_MS);
    expect(server.checks).toBe(2);
    await pass(10_000 + 20_000 + 40_000 + 60_000 + 60_000);
    expect(server.checks).toBe(7);
    expect(logs).toHaveLength(1);
    server.error = null;
    server.refs = 'b';
    await pass(60_000);
    expect(changes).toEqual(['refs']);
    await pass(POLL_MS);
    expect(server.checks).toBe(9);
  });

  it('still does not report what the panel did when the look after it failed', async () => {
    const watcher = await start();
    server.refs = 'b';
    server.error = new Error('gone');
    watcher.suppress();
    await pass(0);
    server.error = null;
    await pass(10_000);
    expect(server.checks).toBe(3);
    expect(changes).toEqual([]);
  });
});
