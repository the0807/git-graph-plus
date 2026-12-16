import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { getGitBinaryPath } from '../git/git-binary';
import { createLimiter } from '../utils/map-limit';

export type RepoType = 'root' | 'submodule' | 'nested';

export interface RepoInfo {
  path: string;
  name: string;
  type: RepoType;
}

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'vendor', 'dist', 'build',
  '.next', '.nuxt', '__pycache__', '.venv', 'venv', '.tox',
]);

const MAX_DEPTH = 3;

// The scan walks a workspace in parallel. A wide tree (hundreds of folders,
// many nested repos) would otherwise start a git process per repo and a
// readdir per folder all at once, risking EMFILE and a CPU spike. Only leaf
// calls take a slot, never the recursion, so the walk can't deadlock.
const gitSlot = createLimiter(8);
const fsSlot = createLimiter(32);

/** Keeps each command line well under Windows' 32k-character limit. */
const MAX_PATHSPEC_CHARS = 8000;

function pathBatches(paths: string[]): string[][] {
  const batches: string[][] = [];
  let batch: string[] = [];
  let length = 0;
  for (const p of paths) {
    if (batch.length > 0 && length + p.length > MAX_PATHSPEC_CHARS) {
      batches.push(batch);
      batch = [];
      length = 0;
    }
    batch.push(p);
    length += p.length + 1;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

export class RepoDiscoveryService {
  private static cache: { repos: RepoInfo[]; cacheKey: string } | null = null;
  // A scan still running, so concurrent callers (activation, the panel) share
  // one walk of the workspace instead of each starting their own.
  private static pending: { promise: Promise<RepoInfo[]>; cacheKey: string } | null = null;

  /**
   * Discover all git repositories within the given workspace folders.
   * Finds the workspace root repo, its submodules, and independent nested repos.
   * Results are cached until clearCache() is called.
   */
  static async discoverRepos(folderPaths: string[]): Promise<RepoInfo[]> {
    const cacheKey = [...folderPaths].sort().join(';');
    if (this.cache && this.cache.cacheKey === cacheKey) {
      return this.cache.repos;
    }
    if (this.pending && this.pending.cacheKey === cacheKey) {
      return this.pending.promise;
    }
    const pending = { promise: this.scan(folderPaths), cacheKey };
    this.pending = pending;
    try {
      const repos = await pending.promise;
      // Only a scan clearCache() didn't discard becomes the cached answer.
      if (this.pending === pending) this.cache = { repos, cacheKey };
      return repos;
    } finally {
      if (this.pending === pending) this.pending = null;
    }
  }

  private static async scan(folderPaths: string[]): Promise<RepoInfo[]> {
    const repos: RepoInfo[] = [];
    const seen = new Set<string>();
    // Case-folded only where the filesystem usually is case-insensitive; on
    // Linux `Repo` and `repo` are two different repositories.
    const caseInsensitive = process.platform === 'win32' || process.platform === 'darwin';
    const normalize = (p: string) => caseInsensitive ? path.resolve(p).toLowerCase() : path.resolve(p);

    // Each folder's toplevel is read at once; results are taken in folder order.
    // A folder that is not a git repo yields null and is still scanned for nested repos.
    const roots = await Promise.all(folderPaths.map(folderPath =>
      this.execGit(['rev-parse', '--show-toplevel'], folderPath).catch(() => null)));
    for (const repoRoot of roots) {
      if (!repoRoot) continue;
      const normRoot = normalize(repoRoot);
      if (!seen.has(normRoot)) {
        seen.add(normRoot);
        repos.push({ path: repoRoot, name: path.basename(repoRoot), type: 'root' });
      }
    }

    // Discover independent nested git repos in workspace folders
    // We do this before submodules to ensure we catch all independent repos first
    for (const folderPath of folderPaths) {
      await this.discoverNestedRepos(folderPath, seen, repos, 0, normalize);
    }

    // Discover submodules recursively from each repo found (both root and nested)
    const subLists = await Promise.all(repos.map(repo => this.getSubmodules(repo.path)));
    for (const subs of subLists) {
      for (const sub of subs) {
        const normSub = normalize(sub.path);
        if (!seen.has(normSub)) {
          seen.add(normSub);
          repos.push(sub);
        } else {
          // An initialized submodule has a `.git` file, so the nested walk
          // above usually reaches it first and labels it 'nested'. git says
          // it is a submodule; trust that.
          const existing = repos.find(r => r.type === 'nested' && normalize(r.path) === normSub);
          if (existing) existing.type = 'submodule';
        }
      }
    }


    const typeOrder: Record<RepoType, number> = { root: 0, nested: 1, submodule: 2 };
    repos.sort((a, b) => typeOrder[a.type] - typeOrder[b.type] || a.name.localeCompare(b.name));

    // De-duplicate names by prepending path segments until unique
    const nameToRepos = new Map<string, RepoInfo[]>();
    for (const repo of repos) {
      const list = nameToRepos.get(repo.name) || [];
      list.push(repo);
      nameToRepos.set(repo.name, list);
    }

    for (const duplicates of nameToRepos.values()) {
      if (duplicates.length > 1) {
        // For each duplicate, try to make it unique by adding parent directories
        for (const repo of duplicates) {
          let currentPath = repo.path;
          let newName = repo.name;
          let partsAdded = 0;
          
          // Keep adding parent dirs until this specific repo name is unique among all repos
          while (partsAdded < 3) {
            const parent = path.dirname(currentPath);
            if (parent === currentPath) break; // Reached root
            const parentName = path.basename(parent);
            if (!parentName) break;

            newName = `${parentName}/${newName}`;
            currentPath = parent;
            partsAdded++;

            // Check if this newName is now unique
            const isUnique = !repos.some(r => r !== repo && r.name === newName);
            if (isUnique) {
              repo.name = newName;
              break;
            }
          }
        }
      }
    }

    return repos;
  }

  static clearCache(): void {
    this.cache = null;
    this.pending = null;
  }

  private static async discoverNestedRepos(
    dir: string, seen: Set<string>, repos: RepoInfo[], depth: number, normalize: (p: string) => string
  ): Promise<void> {
    if (depth >= MAX_DEPTH) { return; }

    let entries: fs.Dirent[];
    try {
      entries = await fsSlot(() => fs.promises.readdir(dir, { withFileTypes: true }));
    } catch {
      return;
    }

    const dirs = entries.filter(e => e.isDirectory() && !IGNORED_DIRS.has(e.name) && !e.name.startsWith('.'));

    // Check all children in parallel - detect repos by .git presence, then verify with git rev-parse
    const results = await Promise.all(dirs.map(async (entry) => {
      const childPath = path.join(dir, entry.name);
      const hasGit = await this.hasGitDir(childPath);
      if (hasGit) {
        try {
          // Verify it's a real git repo and get its canonical root path
          const realRoot = await this.execGit(['rev-parse', '--show-toplevel'], childPath);
          return { childPath: realRoot, hasGit: true };
        } catch {
          // False positive .git folder
          return { childPath, hasGit: false };
        }
      }
      return { childPath, hasGit: false };
    }));

    const toRecurse: string[] = [];
    for (const { childPath, hasGit } of results) {
      const normPath = normalize(childPath);
      if (hasGit && !seen.has(normPath)) {
        seen.add(normPath);
        repos.push({ path: childPath, name: path.basename(childPath), type: 'nested' });
        // Don't recurse into discovered repos
      } else if (!hasGit) {
        toRecurse.push(childPath);
      }
    }

    // Recurse into non-repo directories in parallel
    await Promise.all(toRecurse.map(p => this.discoverNestedRepos(p, seen, repos, depth + 1, normalize)));
  }

  private static async hasGitDir(dir: string): Promise<boolean> {
    // fs.access accepts both directories and files, so worktree-linked checkouts
    // (where `.git` is a file pointing at the real gitdir) are detected too.
    // Bare repositories (no `.git` entry; HEAD/refs/objects at the top level) are
    // intentionally not surfaced — the rest of the extension assumes a working tree.
    try {
      await fsSlot(() => fs.promises.access(path.join(dir, '.git')));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Lists a repo's submodules, initialized or not, and recurses into the
   * initialized ones. `git submodule status --recursive` did the same but ran
   * `git describe` in every submodule (0.7s for 30 of them) and failed
   * outright on a gitlink with no .gitmodules entry.
   */
  private static async getSubmodules(repoPath: string): Promise<RepoInfo[]> {
    const own = await this.listSubmodulePaths(repoPath);
    const nested = await Promise.all(own.map(subPath =>
      fs.existsSync(path.join(subPath, '.git')) ? this.getSubmodules(subPath) : Promise.resolve([]),
    ));
    return [
      ...own.map(subPath => ({ path: subPath, name: path.basename(subPath), type: 'submodule' as const })),
      ...nested.flat(),
    ];
  }

  /** The repo's own submodules: .gitmodules paths that are gitlinks in the index. */
  private static async listSubmodulePaths(repoPath: string): Promise<string[]> {
    let raw: string;
    try {
      raw = await this.execGit(['config', '--file', '.gitmodules', '-z', '--get-regexp', '^submodule\\..*\\.path$'], repoPath);
    } catch {
      return []; // exit 1: no .gitmodules, or no path in it
    }
    // -z: `<key>\n<value>\0` per entry.
    const declared = raw.split('\0').map(entry => entry.slice(entry.indexOf('\n') + 1)).filter(Boolean);
    if (declared.length === 0) return [];
    // Only gitlinks (mode 160000) count: an entry left in .gitmodules after its
    // submodule was removed must not show up.
    const gitlinks = new Set<string>();
    try {
      for (const batch of pathBatches(declared)) {
        const staged = await this.execGit(['--literal-pathspecs', 'ls-files', '--stage', '-z', '--', ...batch], repoPath);
        for (const entry of staged.split('\0')) {
          if (entry.startsWith('160000 ')) gitlinks.add(entry.slice(entry.indexOf('\t') + 1));
        }
      }
    } catch {
      return []; // an unreadable index: list no submodules rather than fail discovery
    }
    return declared.filter(p => gitlinks.has(p)).map(p => path.resolve(repoPath, p));
  }

  private static execGit(args: string[], cwd: string, timeoutMs = 15000): Promise<string> {
    return gitSlot(() => this.spawnGit(args, cwd, timeoutMs));
  }

  private static spawnGit(args: string[], cwd: string, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const proc = spawn(getGitBinaryPath(), args, {
        cwd,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' },
        // No console window flashing up per call on Windows.
        windowsHide: true,
      });

      const timer = setTimeout(() => {
        proc.kill('SIGTERM');
        setTimeout(() => { try { proc.kill('SIGKILL'); } catch { /* already dead */ } }, 2000);
        reject(new Error(`git ${args[0]} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      // Decode once at the end: a chunk boundary can split a multi-byte
      // UTF-8 character (a non-ASCII path), which per-chunk toString() mangles.
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      proc.stdout.on('data', (data: Buffer) => { out.push(data); });
      proc.stderr.on('data', (data: Buffer) => { err.push(data); });
      proc.on('close', (code) => {
        clearTimeout(timer);
        const stdout = Buffer.concat(out).toString('utf8');
        const stderr = Buffer.concat(err).toString('utf8');
        if (code === 0) {
          resolve(stdout.trim());
        } else {
          // Include git's stderr so a discovery failure is diagnosable rather
          // than a bare "git X failed".
          reject(new Error(`git ${args[0]} failed (exit ${code}): ${stderr.trim()}`));
        }
      });
      proc.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }
}
