import { access, lstat, readdir } from 'fs/promises';
import { join } from 'path';
import { gitEnv, runGit } from '../../../src/git/git-process';
import { parseStatusPorcelainZ } from '../../../src/git/git-parser';
import { mapLimit } from '../../../src/utils/map-limit';

/** `file` is relative to the folder, with `/` on every OS. */
export interface FileEvent { file: string; kind: 'change' | 'create' | 'delete' }

const INTERVAL_MS = 5_000;
const STATUS_TIMEOUT_MS = 60_000;
const STAT_LIMIT = 64;

/** The files of a gitdir that FileWatcher watches. */
const GITDIR_FILES = ['HEAD', 'index', 'MERGE_HEAD', 'REBASE_HEAD', 'packed-refs', 'config', 'reftable/tables.list', 'logs/refs/stash'];
const WORKTREE_FILES = ['HEAD', 'gitdir', 'locked', 'reftable/tables.list'];

interface Snapshot {
  /** The state of each file that counts, by path; '' for one that is missing. */
  stamps: Map<string, string>;
  /** Whether a file the last snapshot didn't have is a new one. */
  isNew(file: string): boolean;
}

const exists = (path: string) => access(path).then(() => true, () => false);

/** Whether `folder` is a gitdir, a linked worktree's own included. */
export async function isGitDir(folder: string): Promise<boolean> {
  const [head, objects, commondir] = await Promise.all(['HEAD', 'objects', 'commondir'].map(name => exists(join(folder, name))));
  return head && (objects || commondir);
}

/** Changes whenever the file is written; '' when there is none. */
async function stampOf(path: string): Promise<string> {
  try {
    const { mtimeMs, size, ino } = await lstat(path);
    return `${mtimeMs} ${size} ${ino}`;
  } catch {
    return '';
  }
}

async function filesUnder(folder: string, dir: string): Promise<string[]> {
  const entries = await readdir(join(folder, dir), { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(entries.map(entry => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? filesUnder(folder, path) : [path];
  }));
  return nested.flat();
}

async function snapshotOf(folder: string, files: string[], isNew: Snapshot['isNew']): Promise<Snapshot> {
  const stamps = await mapLimit(files, STAT_LIMIT, file => stampOf(join(folder, file)));
  return { stamps: new Map(files.map((file, i) => [file, stamps[i]])), isNew };
}

async function gitDirSnapshot(folder: string): Promise<Snapshot> {
  const [refs, worktrees] = await Promise.all([
    filesUnder(folder, 'refs'),
    readdir(join(folder, 'worktrees')).catch((): string[] => []),
  ]);
  const files = [...GITDIR_FILES, ...refs, ...worktrees.flatMap(name => WORKTREE_FILES.map(file => `worktrees/${name}/${file}`))];
  return snapshotOf(folder, files, () => true);
}

/** What `git status` lists: a file that leaves the list changed as well. */
async function workingTreeSnapshot(folder: string): Promise<Snapshot> {
  const raw = await runGit(['status', '--porcelain', '-z', '-uall'], { cwd: folder, env: gitEnv({}), timeoutMs: STATUS_TIMEOUT_MS, fallbackEncoding: null });
  const files = new Set<string>();
  const untracked = new Set<string>();
  for (const { x, path, origPath } of parseStatusPorcelainZ(raw)) {
    // A nested repository is listed as a folder.
    const file = path.replace(/\/$/, '');
    files.add(file);
    if (x === '?') untracked.add(file);
    if (origPath) files.add(origPath);
  }
  return snapshotOf(folder, [...files], file => untracked.has(file));
}

async function compare(folder: string, before: Snapshot, now: Snapshot): Promise<FileEvent[]> {
  const events: FileEvent[] = [];
  for (const [file, stamp] of now.stamps) {
    const old = before.stamps.get(file);
    if (stamp === old) continue;
    if (!stamp) events.push({ file, kind: 'delete' });
    else events.push({ file, kind: old === '' || (old === undefined && now.isNew(file)) ? 'create' : 'change' });
  }
  const left = [...before.stamps].filter(([file]) => !now.stamps.has(file));
  const present = await mapLimit(left, STAT_LIMIT, ([file]) => exists(join(folder, file)));
  left.forEach(([file, stamp], i) => {
    if (stamp) events.push({ file, kind: present[i] ? 'change' : 'delete' });
    else if (present[i]) events.push({ file, kind: 'create' });
  });
  return events;
}

/**
 * Reports changes in a gitdir or a working tree by looking at it from time to
 * time, for a folder the OS can't watch.
 */
export function pollFolder(folder: string, onEvent: (event: FileEvent) => void, intervalMs = INTERVAL_MS): { dispose(): void } {
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: Snapshot | null = null;

  const check = async () => {
    try {
      const now = await (await isGitDir(folder) ? gitDirSnapshot(folder) : workingTreeSnapshot(folder));
      const events = last ? await compare(folder, last, now) : [];
      last = now;
      if (!disposed) events.forEach(onEvent);
    } catch {
      // The folder is gone, or git is busy: the next check tells. Logging it
      // would repeat every few seconds.
    }
    // Counted from here, so slow checks don't pile up.
    if (!disposed) timer = setTimeout(() => void check(), intervalMs);
  };
  void check();

  return {
    dispose() {
      disposed = true;
      clearTimeout(timer);
    },
  };
}
