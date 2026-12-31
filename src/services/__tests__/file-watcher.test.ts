import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Shared registry of the fake watchers created during a test, so we can fire
// filesystem events by hand. vi.hoisted keeps it available inside the hoisted
// vi.mock factory below.
const h = vi.hoisted(() => {
  interface FakeWatcher {
    pattern: { pattern: string };
    handlers: Record<'change' | 'create' | 'delete', Array<(uri: unknown) => void>>;
    dispose: ReturnType<typeof vi.fn>;
    fire(kind: 'change' | 'create' | 'delete', uri: unknown): void;
  }
  return {
    watchers: [] as FakeWatcher[],
    scm: { onChange: null as null | (() => void), dispose: vi.fn() },
  };
});

vi.mock('../vscode-git-bridge', () => ({
  watchBuiltinGitStatus: (_repo: string, onChange: () => void) => {
    h.scm.onChange = onChange;
    return { dispose: h.scm.dispose };
  },
}));

vi.mock('vscode', () => {
  class RelativePattern {
    constructor(public base: unknown, public pattern: string) {}
  }
  return {
    RelativePattern,
    Uri: { file: (p: string) => ({ fsPath: p }) },
    Disposable: class { dispose() {} },
    workspace: {
      createFileSystemWatcher: (pattern: { pattern: string }) => {
        const handlers = { change: [], create: [], delete: [] } as Record<'change' | 'create' | 'delete', Array<(uri: unknown) => void>>;
        const w = {
          pattern,
          handlers,
          onDidChange: (cb: (uri: unknown) => void) => { handlers.change.push(cb); return { dispose() {} }; },
          onDidCreate: (cb: (uri: unknown) => void) => { handlers.create.push(cb); return { dispose() {} }; },
          onDidDelete: (cb: (uri: unknown) => void) => { handlers.delete.push(cb); return { dispose() {} }; },
          dispose: vi.fn(),
          fire(kind: 'change' | 'create' | 'delete', uri: unknown) { handlers[kind].forEach(cb => cb(uri)); },
        };
        h.watchers.push(w);
        return w;
      },
    },
  };
});

import type { RepoChange } from '../../git/types';
import { FileWatcher } from '../file-watcher';

const REPO = '/tmp/ggp-fw-test';

function fireOn(patternStr: string, fsPath: string, kind: 'change' | 'create' | 'delete' = 'change') {
  const w = h.watchers.find(w => w.pattern.pattern === patternStr);
  if (!w) throw new Error(`no watcher for pattern ${patternStr}`);
  w.fire(kind, { fsPath });
}

describe('FileWatcher debounce / cooldown / suppress state machine', () => {
  let onChange: ReturnType<typeof vi.fn<(what: RepoChange) => void>>;
  let fw: FileWatcher;

  beforeEach(() => {
    vi.useFakeTimers();
    h.watchers.length = 0;
    onChange = vi.fn();
    fw = new FileWatcher(REPO, onChange);
  });

  afterEach(() => {
    fw.dispose();
    vi.useRealTimers();
  });

  it('coalesces a burst of events into one onChange after the debounce window', () => {
    fireOn('**', `${REPO}/src/a.ts`);
    fireOn('**', `${REPO}/src/b.ts`);
    fireOn('**', `${REPO}/src/c.ts`);
    vi.advanceTimersByTime(499);
    expect(onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('status');
  });

  it('picks the most significant change type (refs over status)', () => {
    fireOn('**', `${REPO}/src/a.ts`);                  // status
    fireOn('refs/**', `${REPO}/.git/refs/heads/main`); // refs
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('refs');
  });

  it('reports a ref change in a reftable repo, where only tables.list moves', () => {
    fireOn('reftable/tables.list', `${REPO}/.git/reftable/tables.list`);
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('refs');
  });

  it('reports a linked worktree switching branch in a reftable repo', () => {
    fireOn('worktrees/*/reftable/tables.list', `${REPO}/.git/worktrees/feat/reftable/tables.list`);
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledWith('refs');
  });

  it('watches the reftable files for the sidebar too', () => {
    h.watchers.length = 0;
    const sidebar = new FileWatcher(REPO, vi.fn(), { refsOnly: true });
    const patterns = h.watchers.map(w => w.pattern.pattern);
    sidebar.dispose();
    expect(patterns).toContain('reftable/tables.list');
    expect(patterns).toContain('worktrees/*/reftable/tables.list');
  });

  it('ignores ref lockfiles from a fetch that moved nothing', () => {
    fireOn('refs/**', `${REPO}/.git/refs/remotes/origin/HEAD.lock`, 'create');
    fireOn('refs/**', `${REPO}/.git/refs/remotes/origin/HEAD.lock`, 'delete');
    vi.advanceTimersByTime(500);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('ignores working-tree changes inside IGNORE_DIRS (e.g. node_modules)', () => {
    fireOn('**', `${REPO}/node_modules/pkg/index.js`);
    vi.advanceTimersByTime(500);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not ignore a repo that itself sits under an IGNORE_DIRS name', () => {
    fw.dispose();
    h.watchers.length = 0;
    fw = new FileWatcher('/tmp/build/repo', onChange);
    fireOn('**', '/tmp/build/repo/src/new.ts', 'create');
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledWith('status');
  });

  it('refreshes the status when the built-in git change list changes', () => {
    h.scm.onChange!();
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledWith('status');
  });

  it('disposes the built-in git subscription', () => {
    h.scm.dispose.mockClear();
    fw.dispose();
    expect(h.scm.dispose).toHaveBeenCalled();
  });

  it('watches the worktree registry, not each worktree\'s private state', () => {
    // `worktrees/**` also matched every worktree's runtime files (index.lock,
    // FETCH_HEAD, COMMIT_EDITMSG, logs/**). In a linked worktree that set is
    // our OWN gitdir, so the panel's git commands fed its own watcher — an
    // endless refresh that restarted any in-flight history search. Only the
    // registry entries `worktree list` actually reports are worth watching.
    const patterns = h.watchers.map(w => w.pattern.pattern);
    expect(patterns).toContain('worktrees/*/{HEAD,gitdir,locked}');
    expect(patterns).not.toContain('worktrees/**');
  });

  // Dropping any stash but the newest rewrites only the reflog of refs/stash.
  it.each([false, true])('sees a stash other than the newest dropped elsewhere (refsOnly: %s)', (refsOnly) => {
    fw.dispose();
    h.watchers.length = 0;
    fw = new FileWatcher(REPO, onChange, { refsOnly });
    fireOn('logs/refs/stash', `${REPO}/.git/logs/refs/stash`);
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledWith('refs');
  });

  it('creates each watch pattern once (refs/** already covers refs/stash)', () => {
    const patterns = h.watchers.map(w => w.pattern.pattern);
    expect(patterns).not.toContain('refs/stash');
    expect(new Set(patterns).size).toBe(patterns.length);
  });

  it('does not fire when disabled', () => {
    fw.enabled = false;
    fireOn('**', `${REPO}/src/a.ts`);
    vi.advanceTimersByTime(500);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not fire after dispose, and disposes every underlying watcher', () => {
    const created = [...h.watchers];
    fw.dispose();
    fireOn('**', `${REPO}/src/a.ts`);
    vi.advanceTimersByTime(500);
    expect(onChange).not.toHaveBeenCalled();
    for (const w of created) expect(w.dispose).toHaveBeenCalled();
  });

  it('suppress() drops ref changes made by the operation its refresh is reading', () => {
    fw.suppress(1000);
    fireOn('refs/**', `${REPO}/.git/refs/heads/main`);
    fireOn('HEAD', `${REPO}/.git/HEAD`);
    vi.advanceTimersByTime(5000);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('suppress() cancels a ref change already waiting out the debounce', () => {
    fireOn('refs/**', `${REPO}/.git/refs/heads/main`);
    vi.advanceTimersByTime(200);
    fw.suppress(1000);
    vi.advanceTimersByTime(5000);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('suppress() keeps a pending working-tree change and delivers it after the window', () => {
    fireOn('**', `${REPO}/src/a.ts`);
    fireOn('refs/**', `${REPO}/.git/refs/heads/main`);
    vi.advanceTimersByTime(200);
    fw.suppress(1000);
    vi.advanceTimersByTime(1500);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('status');
  });

  it('ref changes are delivered again once the suppress window ends', () => {
    fw.suppress(1000);
    vi.advanceTimersByTime(1000);
    fireOn('refs/**', `${REPO}/.git/refs/heads/main`);
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledWith('refs');
  });

  it('suppress() absorbs events during the window, then re-triggers once afterwards', () => {
    fw.suppress(1000);
    fireOn('**', `${REPO}/src/a.ts`);
    // Still inside the suppression window → nothing yet.
    vi.advanceTimersByTime(500);
    expect(onChange).not.toHaveBeenCalled();
    // Cooldown ends at 1000ms → a coalesced re-trigger is scheduled…
    vi.advanceTimersByTime(500);
    // …which then waits out its own debounce.
    vi.advanceTimersByTime(500);
    // Exactly one delivery, carrying the change type absorbed during the window
    // (the pending 'status' is retained and outranks the re-trigger's 'unknown').
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('status');
  });
});

describe('FileWatcher gitignored working-tree changes', () => {
  let onChange: ReturnType<typeof vi.fn<(what: RepoChange) => void>>;
  let ignoredPaths: ReturnType<typeof vi.fn<(paths: string[]) => Promise<Set<string>>>>;
  let fw: FileWatcher;
  const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

  beforeEach(() => {
    vi.useFakeTimers();
    h.watchers.length = 0;
    onChange = vi.fn();
    ignoredPaths = vi.fn(async (paths: string[]) => new Set(paths.filter(p => p.startsWith('tmp/'))));
    fw = new FileWatcher(REPO, onChange, { ignoredPaths });
  });

  afterEach(() => {
    fw.dispose();
    vi.useRealTimers();
  });

  it('skips the refresh when every changed file is gitignored', async () => {
    fireOn('**', `${REPO}/tmp/build.log`);
    fireOn('**', `${REPO}/tmp/cache/x.bin`);
    vi.advanceTimersByTime(500);
    await flush();
    expect(ignoredPaths).toHaveBeenCalledWith(['tmp/build.log', 'tmp/cache/x.bin']);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('refreshes when any changed file is not ignored', async () => {
    fireOn('**', `${REPO}/tmp/build.log`);
    fireOn('**', `${REPO}/src/a.ts`);
    vi.advanceTimersByTime(500);
    await flush();
    expect(onChange).toHaveBeenCalledWith('status');
  });

  it('refreshes when the check fails', async () => {
    ignoredPaths.mockRejectedValueOnce(new Error('git missing'));
    fireOn('**', `${REPO}/tmp/build.log`);
    vi.advanceTimersByTime(500);
    await flush();
    expect(onChange).toHaveBeenCalledWith('status');
  });

  it('refreshes without asking once more files changed than are worth checking', async () => {
    for (let i = 0; i < 2000; i++) fireOn('**', `${REPO}/tmp/gen/${i}.o`);
    vi.advanceTimersByTime(500);
    await flush();
    expect(ignoredPaths).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledWith('status');
  });

  it('does not ask about files when the index or a ref changed too', async () => {
    fireOn('**', `${REPO}/tmp/build.log`);
    fireOn('index', `${REPO}/.git/index`);
    vi.advanceTimersByTime(500);
    await flush();
    expect(ignoredPaths).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledWith('status');
  });

  it('holds events that arrive during the check and delivers them after', async () => {
    let answer!: (s: Set<string>) => void;
    ignoredPaths.mockImplementationOnce(() => new Promise(r => { answer = r; }));
    fireOn('**', `${REPO}/tmp/build.log`);
    vi.advanceTimersByTime(500);
    fireOn('refs/**', `${REPO}/.git/refs/heads/main`);
    answer(new Set(['tmp/build.log']));
    await flush();
    expect(onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledWith('refs');
  });
});

describe('FileWatcher refsOnly (sidebar)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.watchers.length = 0;
    h.scm.onChange = null;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('watches refs but not the working tree, the index or the built-in git status', () => {
    const onChange = vi.fn();
    const fw = new FileWatcher(REPO, onChange, { refsOnly: true });
    const patterns = h.watchers.map(w => w.pattern.pattern);
    expect(patterns).toContain('refs/**');
    expect(patterns).toContain('HEAD');
    expect(patterns).not.toContain('**');
    expect(patterns).not.toContain('index');
    // A merge or rebase starting or ending moves no ref the sidebar shows.
    expect(patterns).not.toContain('MERGE_HEAD');
    expect(patterns).not.toContain('REBASE_HEAD');
    expect(patterns).not.toContain('BISECT_START');
    expect(h.scm.onChange).toBeNull();

    fireOn('refs/**', `${REPO}/.git/refs/heads/main`);
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledWith('refs');
    fw.dispose();
  });
});
