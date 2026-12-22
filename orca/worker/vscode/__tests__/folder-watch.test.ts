import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileEvent } from '../folder-poll';
import { watchFolder, type FolderWatchOptions } from '../folder-watch';
import { connectHost } from '../host';

const log = vi.fn();
const SLOW = { timeout: 10_000, interval: 100 };
let dir: string;
let events: FileEvent[];
let stop: (() => void) | null = null;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'ggp-watch-')));
  events = [];
  log.mockClear();
  connectHost({ language: 'en', root: '/', openSourceControl: async () => {}, log });
});
afterEach(() => {
  stop?.();
  stop = null;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function write(file: string, content = 'x'): void {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), content);
}

/** One watch per folder, as on Linux. */
function start(options: FolderWatchOptions = {}): void {
  stop = watchFolder(dir, event => { events.push(event); }, { recursive: false, ...options }).dispose;
}

const saw = (file: string, kind?: FileEvent['kind']) => events.some(e => e.file === file && (!kind || e.kind === kind));

/** Until the folder of `file` is watched, a change in it goes unseen. */
const seenWhenWritten = (file: string) => vi.waitFor(() => {
  write(file, String(Math.random()));
  expect(saw(file)).toBe(true);
}, SLOW);

const quiet = () => new Promise(r => setTimeout(r, 400));

describe('watchFolder with a watch per folder', () => {
  it('reports files created, changed and deleted in a subfolder', async () => {
    write('src/deep/a.ts');
    start();
    await seenWhenWritten('src/deep/a.ts');
    write('src/deep/b.ts');
    await vi.waitFor(() => expect(saw('src/deep/b.ts')).toBe(true), SLOW);
    rmSync(join(dir, 'src/deep/a.ts'));
    await vi.waitFor(() => expect(saw('src/deep/a.ts', 'delete')).toBe(true), SLOW);
  });

  it('reports files of a folder made later, also ones written before it is watched', async () => {
    write('a.ts');
    start();
    await seenWhenWritten('a.ts');
    write('new/deep/b.ts');
    await vi.waitFor(() => expect(saw('new/deep/b.ts', 'create')).toBe(true), SLOW);
    events.length = 0;
    await seenWhenWritten('new/deep/b.ts');
  });

  it('follows a folder that is removed and made again, or renamed', async () => {
    write('src/a.ts');
    start();
    await seenWhenWritten('src/a.ts');
    rmSync(join(dir, 'src'), { recursive: true });
    await vi.waitFor(() => expect(saw('src', 'delete')).toBe(true), SLOW);
    events.length = 0;
    await seenWhenWritten('src/a.ts');
    renameSync(join(dir, 'src'), join(dir, 'lib'));
    await vi.waitFor(() => expect(saw('lib/a.ts')).toBe(true), SLOW);
    events.length = 0;
    await seenWhenWritten('lib/a.ts');
    expect(saw('src/a.ts')).toBe(false);
  });

  it('watches no folder whose changes are ignored', async () => {
    for (let i = 0; i < 10; i++) {
      write(`node_modules/p${i}/b.js`);
      write(`packages/a/node_modules/p${i}/b.js`);
      write(`.git/objects/${i}0/x`);
    }
    // The root, packages and packages/a.
    start({ maxDirs: 3 });
    await seenWhenWritten('packages/a/c.ts');
    expect(log).not.toHaveBeenCalled();
    write('node_modules/p1/b.js', 'changed');
    await quiet();
    expect(events.filter(e => e.file.includes('p1'))).toEqual([]);
  });

  it('watches a branch folder of a gitdir whatever its name, but not the objects', async () => {
    write('HEAD', 'ref: refs/heads/main\n');
    for (let i = 0; i < 10; i++) {
      write(`objects/${i}0/x`);
      write(`logs/refs/heads/${i}/x`);
      write(`worktrees/w/logs/${i}/x`);
      write(`modules/m${i}/HEAD`);
    }
    write('refs/heads/build/x');
    write('refs/heads/logs/y');
    write('logs/refs/stash');
    // The root, refs, heads, build, logs, worktrees, w, and logs and refs for the stash's reflog.
    start({ maxDirs: 9 });
    await seenWhenWritten('refs/heads/build/x');
    await seenWhenWritten('refs/heads/logs/y');
    await seenWhenWritten('worktrees/w/locked');
    await seenWhenWritten('logs/refs/stash');
    expect(log).not.toHaveBeenCalled();
  });

  it('checks from time to time instead when there are too many folders', async () => {
    write('HEAD', 'ref: refs/heads/main\n');
    write('objects/x');
    for (let i = 0; i < 10; i++) write(`refs/heads/f${i}/x`);
    start({ maxDirs: 5, pollMs: 50 });
    await vi.waitFor(() => expect(log).toHaveBeenCalledOnce(), SLOW);
    await seenWhenWritten('refs/heads/f9/x');
    expect(log).toHaveBeenCalledOnce();
  });

  it.each([true, false])('checks from time to time when the folder cannot be watched (recursive: %s)', async recursive => {
    rmSync(dir, { recursive: true });
    start({ recursive, pollMs: 50 });
    expect(log).toHaveBeenCalledOnce();
    write('objects/x');
    write('HEAD', 'ref: refs/heads/main\n');
    await seenWhenWritten('refs/heads/main');
    expect(log).toHaveBeenCalledOnce();
  });

  it('is silent after dispose, also when that comes while it starts', async () => {
    write('src/a.ts');
    start();
    stop?.();
    await quiet();
    write('src/a.ts', 'y');
    write('b.ts');
    await quiet();
    expect(events).toEqual([]);
  });
});
