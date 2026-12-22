import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runGit } from '../../../../src/git/__tests__/integration/helpers';
import { pollFolder, type FileEvent } from '../folder-poll';
import { connectHost } from '../host';

const SLOW = { timeout: 10_000, interval: 50 };
let dir: string;
let events: FileEvent[];
let stop: (() => void) | null = null;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'ggp-poll-')));
  events = [];
  connectHost({ language: 'en', root: '/', openSourceControl: async () => {}, log: () => {} });
});
afterEach(async () => {
  stop?.();
  stop = null;
  // A check still running holds the folder open on Windows.
  await quiet();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function write(file: string, content: string): void {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), content);
}
const quiet = () => new Promise(r => setTimeout(r, 400));

/** Resolves once the first check, which later ones are compared with, is done. */
async function start(folder = dir): Promise<void> {
  stop = pollFolder(folder, event => { events.push(event); }, 30).dispose;
  await new Promise(r => setTimeout(r, 1_000));
  expect(events).toEqual([]);
}
async function next(): Promise<FileEvent[]> {
  await vi.waitFor(() => expect(events.length).toBeGreaterThan(0), SLOW);
  await quiet();
  // A check can come between two writes of one file.
  return [...new Map(events.splice(0).map(event => [event.file, event])).values()];
}

describe('pollFolder on a gitdir', () => {
  it('names the files the graph depends on, and only when they change', async () => {
    write('HEAD', 'ref: refs/heads/main\n');
    write('index', 'a');
    write('objects/x', 'a');
    write('worktrees/w/HEAD', 'a');
    write('refs/heads/x', 'a');
    await start();

    write('HEAD', 'ref: refs/heads/other\n');
    expect(await next()).toEqual([{ file: 'HEAD', kind: 'change' }]);
    write('refs/heads/x', 'bb');
    expect(await next()).toEqual([{ file: 'refs/heads/x', kind: 'change' }]);
    write('refs/heads/deep/y', 'a');
    expect(await next()).toEqual([{ file: 'refs/heads/deep/y', kind: 'create' }]);
    write('index', 'bb');
    expect(await next()).toEqual([{ file: 'index', kind: 'change' }]);
    write('MERGE_HEAD', 'a');
    expect(await next()).toEqual([{ file: 'MERGE_HEAD', kind: 'create' }]);
    rmSync(join(dir, 'worktrees'), { recursive: true });
    expect(await next()).toEqual([{ file: 'worktrees/w/HEAD', kind: 'delete' }]);
    write('logs/refs/stash', 'a');
    expect(await next()).toEqual([{ file: 'logs/refs/stash', kind: 'create' }]);
    write('objects/y', 'a');
    write('logs/HEAD', 'a');
    await quiet();
    expect(events).toEqual([]);
  });

  it('knows a linked worktree\'s gitdir', async () => {
    write('HEAD', 'ref: refs/heads/w\n');
    write('commondir', '../..\n');
    await start();
    write('index', 'a');
    expect(await next()).toEqual([{ file: 'index', kind: 'create' }]);
  });
});

describe('pollFolder on a working tree', () => {
  beforeEach(() => {
    runGit(dir, ['init', '-q']);
    write('a.txt', 'one\n');
    write('b.txt', 'one\n');
    write('.gitignore', '*.log\n');
    runGit(dir, ['add', '.']);
    runGit(dir, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'one']);
  });

  it('reports new, changed, changed again and restored files, but no ignored one', async () => {
    await start();
    write('한글/new.txt', 'x');
    expect(await next()).toEqual([{ file: '한글/new.txt', kind: 'create' }]);
    write('a.txt', 'two two\n');
    expect(await next()).toEqual([{ file: 'a.txt', kind: 'change' }]);
    write('a.txt', 'three three\n');
    expect(await next()).toEqual([{ file: 'a.txt', kind: 'change' }]);
    write('a.txt', 'one\n');
    expect(await next()).toEqual([{ file: 'a.txt', kind: 'change' }]);
    rmSync(join(dir, 'b.txt'));
    expect(await next()).toEqual([{ file: 'b.txt', kind: 'delete' }]);
    rmSync(join(dir, '한글'), { recursive: true });
    expect(await next()).toEqual([{ file: '한글/new.txt', kind: 'delete' }]);
    write('build.log', 'x');
    await quiet();
    expect(events).toEqual([]);
  });

  it('leaves the index alone', async () => {
    const index = join(dir, '.git', 'index');
    // git would refresh its stat cache for a file with a new time.
    utimesSync(join(dir, 'a.txt'), new Date(2020, 1), new Date(2020, 1));
    const before = [statSync(index).mtimeMs, readFileSync(index).toString('hex')];
    await start();
    expect([statSync(index).mtimeMs, readFileSync(index).toString('hex')]).toEqual(before);
  });

  it('does not check any more after dispose, also while a check runs', async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout');
    pollFolder(dir, event => { events.push(event); }, 30).dispose();
    await quiet();
    timers.mockClear();
    write('a.txt', 'two two\n');
    await quiet();
    expect(timers).toHaveBeenCalledTimes(1);
    expect(events).toEqual([]);
    timers.mockRestore();
  });
});
