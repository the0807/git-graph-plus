import { watch, type FSWatcher } from 'fs';
import { lstat, readdir } from 'fs/promises';
import { basename, join } from 'path';
import { HEAVY_DIRS } from '../../../src/utils/heavy-dirs';
import { isGitDir, pollFolder, type FileEvent } from './folder-poll';
import { logFailure } from './host';

/** Linux allows a user 8,192 watches on small machines, shared by all programs. */
const MAX_DIRS = 4_096;

/** Folders of a gitdir that hold nothing FileWatcher watches. By path: a
 *  branch may be named `logs/x`. Of the logs only `logs/refs/stash` counts. */
const UNWATCHED_IN_GITDIR = /^(?:(?:worktrees\/[^/]+\/)?(?:objects|lfs|modules|hooks)|worktrees\/[^/]+\/logs|logs\/refs\/[^/]+)$/;

export interface FolderWatchOptions {
  /** Let the OS watch the folders below. Linux has no such watch: Node would
   *  set one on every folder, `node_modules` included. */
  recursive?: boolean;
  maxDirs?: number;
  pollMs?: number;
}

type OnEvent = (event: FileEvent) => void;
type OnFail = (err: unknown) => void;

const isMissing = (err: unknown) => (err as NodeJS.ErrnoException).code === 'ENOENT';

/** Whether the entry is a folder, or null when it is gone. */
const isFolder = (path: string) => lstat(path).then(entry => entry.isDirectory(), () => null);

function watchRecursively(folder: string, onEvent: OnEvent, onFail: OnFail): () => void {
  const watcher = watch(folder, { recursive: true }, (type, name) => {
    if (name === null) return;
    const file = name.replace(/\\/g, '/');
    if (type === 'change') { onEvent({ file, kind: 'change' }); return; }
    // `rename` is an entry appearing or going away.
    void isFolder(join(folder, name)).then(found => onEvent({ file, kind: found === null ? 'delete' : 'create' }));
  });
  watcher.on('error', onFail);
  return () => watcher.close();
}

/** One watch per folder that matters. */
class TreeWatch {
  /** By path relative to the root, which is ''. */
  private readonly dirs = new Map<string, FSWatcher>();
  private closed = false;
  private gitDir = false;
  /** Folders are walked and dropped one after another, so an old answer
   *  can't undo a newer one. */
  private last: Promise<void>;

  constructor(private readonly root: string, private readonly maxDirs: number, private readonly onEvent: OnEvent, private readonly onFail: OnFail) {
    this.watchDir('');
    this.last = this.start();
  }

  close(): void {
    this.closed = true;
    for (const watcher of this.dirs.values()) watcher.close();
    this.dirs.clear();
  }

  private async start(): Promise<void> {
    this.gitDir = await isGitDir(this.root);
    await this.walk('', false);
  }

  private fire(file: string, kind: FileEvent['kind']): void {
    if (!this.closed) this.onEvent({ file, kind });
  }

  private skips(dir: string): boolean {
    return this.gitDir ? UNWATCHED_IN_GITDIR.test(dir) : HEAVY_DIRS.has(basename(dir));
  }

  private watchDir(dir: string): void {
    const watcher = watch(join(this.root, dir), (type, name) => {
      if (name === null) return;
      const file = dir ? `${dir}/${name}` : name;
      if (type === 'change') this.fire(file, 'change');
      else this.last = this.last.then(() => this.entryChanged(file));
    });
    // Unhandled, it would end the worker.
    watcher.on('error', err => {
      void isFolder(join(this.root, dir)).then(found => {
        // Windows reports a watched folder that is removed as an error.
        if (found === null && dir) this.drop(dir);
        else if (!this.closed) this.onFail(err);
      });
    });
    this.dirs.get(dir)?.close();
    this.dirs.set(dir, watcher);
  }

  /** An entry appeared or went away. */
  private async entryChanged(file: string): Promise<void> {
    if (this.closed) return;
    const found = await isFolder(join(this.root, file));
    // Also when it is there: it may be another folder of the same name.
    this.drop(file);
    this.fire(file, found === null ? 'delete' : 'create');
    if (found) await this.add(file, true);
  }

  private drop(dir: string): void {
    if (!this.dirs.has(dir)) return;
    for (const [path, watcher] of this.dirs) {
      if (path !== dir && !path.startsWith(`${dir}/`)) continue;
      watcher.close();
      this.dirs.delete(path);
    }
  }

  /** @param report Tell of what is in it: written before it was watched. */
  private async add(dir: string, report: boolean): Promise<void> {
    if (this.closed || this.skips(dir)) return;
    if (this.dirs.size >= this.maxDirs) {
      this.onFail(new Error(`it has more than ${this.maxDirs} folders`));
      return;
    }
    try {
      this.watchDir(dir);
    } catch (err) {
      // Removed meanwhile, or the system has no watch left.
      if (!isMissing(err)) this.onFail(err);
      return;
    }
    await this.walk(dir, report);
  }

  private async walk(dir: string, report: boolean): Promise<void> {
    const entries = await readdir(join(this.root, dir), { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (this.closed) return;
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (report) this.fire(path, 'create');
      if (entry.isDirectory()) await this.add(path, report);
    }
  }
}

/**
 * Reports the changes below a folder. Where the OS can't watch it (it is
 * missing, has too many folders, or Linux ran out of watches), the folder is
 * looked at from time to time instead.
 */
export function watchFolder(folder: string, onEvent: OnEvent, options: FolderWatchOptions = {}): { dispose(): void } {
  const { recursive = process.platform !== 'linux', maxDirs = MAX_DIRS, pollMs } = options;
  let state: 'watching' | 'polling' | 'disposed' = 'watching';
  let stop = () => {};

  const fallBack = (err: unknown) => {
    if (state !== 'watching') return;
    state = 'polling';
    logFailure(`cannot watch ${folder}, so it is checked every few seconds`, err);
    stop();
    stop = pollFolder(folder, onEvent, pollMs).dispose;
  };

  try {
    if (recursive) {
      stop = watchRecursively(folder, onEvent, fallBack);
    } else {
      const tree = new TreeWatch(folder, maxDirs, onEvent, fallBack);
      stop = () => tree.close();
    }
  } catch (err) {
    fallBack(err);
  }

  return {
    dispose() {
      state = 'disposed';
      stop();
    },
  };
}
