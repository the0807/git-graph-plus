import { currentRepoHost } from '../git/current-host';
import type { RepoHost } from '../git/repo-host';
import { literalPaths } from '../git/pathspec';
import { createLimiter } from '../utils/map-limit';
import { pathBatches } from '../utils/path-batches';
import { pathKey } from '../utils/path';
import { HEAVY_DIRS } from '../utils/heavy-dirs';

export type { RepoType, RepoInfo } from '../git/types';
import type { RepoInfo, RepoType } from '../git/types';

const MAX_DEPTH = 3;

// A folder with many repositories would otherwise start a git process for each
// at once. Only the git calls take a slot, never the recursion, so it can't
// deadlock.
const gitSlot = createLimiter(8);

export class RepoDiscoveryService {
  // Answers per set of folders scanned: activation scans the workspace
  // folders, the panel those plus VS Code's repos and its own, and with one
  // slot each scan pushed the other's answer out.
  private static cache = new Map<string, RepoInfo[]>();
  // A scan still running, so concurrent callers (activation, the panel) share
  // one walk of the workspace instead of each starting their own.
  private static pending = new Map<string, Promise<RepoInfo[]>>();
  /** Bumped by clearCache(): a scan started before it answers its caller
   *  but isn't cached. */
  private static generation = 0;

  /**
   * Discover all git repositories within the given workspace folders.
   * Finds the workspace root repo, its submodules, and independent nested repos.
   * Results are cached until clearCache() is called.
   */
  static async discoverRepos(folderPaths: string[]): Promise<RepoInfo[]> {
    const cacheKey = [...new Set(folderPaths.map(p => pathKey(p)))].sort().join('\0');
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;
    const running = this.pending.get(cacheKey);
    if (running) return running;
    const generation = this.generation;
    const promise = this.scan(currentRepoHost(), folderPaths);
    this.pending.set(cacheKey, promise);
    try {
      const repos = await promise;
      if (generation === this.generation) this.cache.set(cacheKey, repos);
      return repos;
    } finally {
      if (this.pending.get(cacheKey) === promise) this.pending.delete(cacheKey);
    }
  }

  private static async scan(host: RepoHost, folderPaths: string[]): Promise<RepoInfo[]> {
    const { path } = host;
    const repos: RepoInfo[] = [];
    const seen = new Set<string>();
    const normalize = (p: string) => pathKey(path.resolve(p));

    // Each folder's toplevel is read at once; results are taken in folder order.
    // A folder that is not a git repo yields null and is still scanned for nested repos.
    const roots = await Promise.all(folderPaths.map(folderPath =>
      this.execGit(host, ['rev-parse', '--show-toplevel'], folderPath).catch(() => null)));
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
      for (const nested of await this.nestedRepos(host, folderPath, MAX_DEPTH)) {
        if (seen.has(normalize(nested))) continue;
        seen.add(normalize(nested));
        repos.push({ path: nested, name: path.basename(nested), type: 'nested' });
      }
    }

    // Discover submodules recursively from each repo found (both root and nested)
    const subLists = await Promise.all(repos.map(repo => this.getSubmodules(host, repo.path)));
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
    this.generation++;
    this.cache.clear();
    this.pending.clear();
  }

  /**
   * The repositories below `folder`, not those inside another one. Bare ones
   * (no `.git` entry; HEAD/refs/objects at the top level) are left out: the
   * rest of the extension assumes a working tree.
   */
  private static async nestedRepos(host: RepoHost, folder: string, maxDepth: number): Promise<string[]> {
    if (maxDepth <= 0) return [];
    const found = await host.gitFolders(folder, { maxDepth, skip: HEAVY_DIRS });
    return (await Promise.all(found.map(async child => {
      try {
        // Its root as git writes it, which also tells a real repository.
        return [await this.execGit(host, ['rev-parse', '--show-toplevel'], child)];
      } catch {
        // A `.git` that is none: look inside, as in any other folder.
        const depth = host.path.relative(folder, child).split(host.path.sep).length;
        return this.nestedRepos(host, child, maxDepth - depth);
      }
    }))).flat();
  }

  /**
   * Lists a repo's submodules, initialized or not, and recurses into the
   * initialized ones. `git submodule status --recursive` did the same but ran
   * `git describe` in every submodule (0.7s for 30 of them) and failed
   * outright on a gitlink with no .gitmodules entry.
   */
  private static async getSubmodules(host: RepoHost, repoPath: string): Promise<RepoInfo[]> {
    const { path } = host;
    const own = await this.listSubmodulePaths(host, repoPath);
    const nested = await Promise.all(own.map(async subPath => (
      await host.exists(path.join(subPath, '.git')) ? this.getSubmodules(host, subPath) : []
    )));
    return [
      ...own.map(subPath => ({ path: subPath, name: path.basename(subPath), type: 'submodule' as const })),
      ...nested.flat(),
    ];
  }

  /** The repo's own submodules: .gitmodules paths that are gitlinks in the index. */
  private static async listSubmodulePaths(host: RepoHost, repoPath: string): Promise<string[]> {
    let raw: string;
    try {
      raw = await this.execGit(host, ['config', '--file', '.gitmodules', '-z', '--get-regexp', '^submodule\\..*\\.path$'], repoPath);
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
      for (const batch of pathBatches(literalPaths(declared))) {
        const staged = await this.execGit(host, ['ls-files', '--stage', '-z', '--', ...batch], repoPath);
        for (const entry of staged.split('\0')) {
          if (entry.startsWith('160000 ')) gitlinks.add(entry.slice(entry.indexOf('\t') + 1));
        }
      }
    } catch {
      return []; // an unreadable index: list no submodules rather than fail discovery
    }
    return declared.filter(p => gitlinks.has(p)).map(p => host.path.resolve(repoPath, p));
  }

  /** Discovery's own reads go through the shared runner, outside any one repo's
   *  GitService: stdout without its last line break, or a GitError. Not trimmed,
   *  as a path can end in a space. */
  private static async execGit(host: RepoHost, args: string[], cwd: string, timeoutMs = 15000): Promise<string> {
    const out = await gitSlot(() => host.runGit(args, { cwd, timeoutMs, fallbackEncoding: null }));
    return out.replace(/\r?\n$/, '');
  }
}
