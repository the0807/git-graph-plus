import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, realpathSync } from 'fs';
import { tmpdir } from 'os';
import { basename, join, resolve } from 'path';
import { pathToFileURL } from 'url';
import { RepoDiscoveryService } from '../repo-discovery';
import { initRepo as initEmptyRepo, runGit as git } from '../../git/__tests__/integration/helpers';

/**
 * Integration-style tests for `RepoDiscoveryService`. They create real git
 * repos on disk (cheap with `init`) rather than mocking the spawn boundary,
 * because the value of this service is the interplay of git CLI + filesystem
 * traversal — mocking either side would just rehearse the implementation.
 */

function initRepo(path: string): void {
  initEmptyRepo(path);
  writeFileSync(join(path, 'README.md'), 'r\n');
  git(path, ['add', '-A']);
  git(path, ['commit', '-m', 'init']);
}

/** A repo's path with the platform's separators: git prints `/` on Windows too. */
const at = (repo: { path: string }) => resolve(repo.path);

describe('RepoDiscoveryService', () => {
  let root: string;

  beforeEach(() => {
    // realpath resolves the macOS /var → /private/var symlink and Windows 8.3
    // names (RUNNER~1), so paths we construct match the canonical ones git
    // returns from --show-toplevel.
    root = realpathSync.native(mkdtempSync(join(tmpdir(), 'ggp-repo-disc-')));
    RepoDiscoveryService.clearCache();
  });
  afterEach(() => {
    try { rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
    RepoDiscoveryService.clearCache();
  });

  describe('root detection', () => {
    it('returns single root repo when workspace folder is itself a git repo', async () => {
      initRepo(root);
      const repos = await RepoDiscoveryService.discoverRepos([root]);
      const roots = repos.filter(r => r.type === 'root');
      expect(roots).toHaveLength(1);
      expect(roots[0].name).toBe(basename(root));
    });

    it('returns empty list when no git repo present and no nested repos', async () => {
      // Just an empty workspace folder with nothing in it.
      const repos = await RepoDiscoveryService.discoverRepos([root]);
      expect(repos).toEqual([]);
    });

    it('dedupes when two folder paths resolve to the same repo', async () => {
      initRepo(root);
      const subDir = join(root, 'sub');
      mkdirSync(subDir);
      // Same repo accessed via two paths (root and root/sub which is inside it)
      // should only appear once. discoverRepos uses git rev-parse --show-toplevel
      // so both resolve back to `root`.
      const repos = await RepoDiscoveryService.discoverRepos([root, subDir]);
      const roots = repos.filter(r => r.type === 'root');
      expect(roots).toHaveLength(1);
    });
  });

  describe('nested repo discovery', () => {
    // Windows drops a space at the end of a name.
    it.skipIf(process.platform === 'win32')('keeps a space at the end of a path', async () => {
      const nested = join(root, 'project ');
      initRepo(nested);
      expect((await RepoDiscoveryService.discoverRepos([root])).map(r => r.path)).toEqual([nested]);
      expect((await RepoDiscoveryService.discoverRepos([nested])).map(r => r.path)).toEqual([nested]);
    });

    it('finds an independent git repo inside a non-git workspace folder', async () => {
      const nested = join(root, 'nested-project');
      initRepo(nested);

      const repos = await RepoDiscoveryService.discoverRepos([root]);
      const found = repos.find(r => at(r) === nested);
      expect(found).toBeDefined();
      expect(found?.type).toBe('nested');
      expect(found?.name).toBe('nested-project');
    });

    it('finds every repo of a wide tree, more than run at once', async () => {
      // More repos than git processes allowed in flight, spread over folders.
      const paths: string[] = [];
      for (let i = 0; i < 20; i++) {
        const p = join(root, `group${i % 4}`, `repo${i}`);
        mkdirSync(p, { recursive: true });
        git(p, ['init', '--initial-branch=main']);
        paths.push(p);
      }
      const repos = await RepoDiscoveryService.discoverRepos([root]);
      expect(repos.map(at).sort()).toEqual(paths.sort());
    });

    it('does not recurse into a discovered nested repo', async () => {
      // A nested repo with another git repo inside should still surface as
      // one entry (the outer nested); the inner one is hidden because we
      // stop descending once we hit a .git directory.
      const outer = join(root, 'outer');
      initRepo(outer);
      const inner = join(outer, 'inner-do-not-find');
      initRepo(inner);

      const repos = await RepoDiscoveryService.discoverRepos([root]);
      expect(repos.find(r => at(r) === outer)).toBeDefined();
      expect(repos.find(r => at(r) === inner)).toBeUndefined();
    });

    it('skips IGNORED_DIRS (node_modules, dist, build, .venv, etc.)', async () => {
      // Plant a repo inside each ignored directory; none should be returned.
      for (const ignored of ['node_modules', 'dist', 'build', '.venv', 'vendor']) {
        initRepo(join(root, ignored, 'pkg'));
      }
      // Sanity: a non-ignored sibling IS picked up.
      const visible = join(root, 'visible');
      initRepo(visible);

      const repos = await RepoDiscoveryService.discoverRepos([root]);
      expect(repos.map(at)).toEqual([visible]);
    });

    it('skips hidden directories (starting with .)', async () => {
      const hidden = join(root, '.hidden-pkg');
      initRepo(hidden);
      const repos = await RepoDiscoveryService.discoverRepos([root]);
      expect(repos.find(r => at(r) === hidden)).toBeUndefined();
    });

    it('finds repos up to three folders down and none deeper (MAX_DEPTH)', async () => {
      // The scan reads root's children, then theirs, then theirs: root/a/b/<repo>
      // is the deepest repo it finds.
      const deepest = join(root, 'a', 'b', 'just-right');
      initRepo(deepest);
      const tooDeep = join(root, 'a', 'b', 'c', 'too-deep');
      initRepo(tooDeep);

      const repos = await RepoDiscoveryService.discoverRepos([root]);
      expect(repos.find(r => at(r) === deepest)).toBeDefined();
      expect(repos.find(r => at(r) === tooDeep)).toBeUndefined();
    });
  });

  describe('submodule discovery', () => {
    it('detects submodules registered in .gitmodules via getSubmodules path', async () => {
      // To verify the submodule code path specifically (rather than the nested
      // walker stumbling onto the submodule first), place the submodule inside
      // an IGNORED_DIR — the walker won't descend into `vendor/`, so the entry
      // can only surface through the submodule listing.
      const library = realpathSync.native(mkdtempSync(join(tmpdir(), 'ggp-sub-lib-')));
      initRepo(library);

      const parent = join(root, 'parent');
      initRepo(parent);
      // file:// + protocol.file.allow are required because git restricts
      // file-transport submodules since CVE-2022-39253.
      git(parent, [
        '-c', 'protocol.file.allow=always',
        'submodule', 'add', pathToFileURL(library).href, 'vendor/lib',
      ]);
      git(parent, ['commit', '-m', 'add submodule']);

      try {
        const repos = await RepoDiscoveryService.discoverRepos([parent]);
        const sub = repos.find(r => at(r) === join(parent, 'vendor', 'lib'));
        expect(sub).toBeDefined();
        expect(sub?.type).toBe('submodule');
        expect(sub?.name).toBe('lib');
      } finally {
        rmSync(library, { recursive: true, force: true });
      }
    });

    it('labels a submodule the nested walker reaches first as a submodule', async () => {
      // `libs/` is not ignored, so the walker finds the submodule's `.git` file
      // before the submodule listing runs. The path also has a space, which
      // the listing must keep.
      const library = realpathSync.native(mkdtempSync(join(tmpdir(), 'ggp-sub-lib-')));
      initRepo(library);

      const parent = join(root, 'parent');
      initRepo(parent);
      git(parent, [
        '-c', 'protocol.file.allow=always',
        'submodule', 'add', pathToFileURL(library).href, 'libs/my lib',
      ]);
      git(parent, ['commit', '-m', 'add submodule']);

      try {
        const repos = await RepoDiscoveryService.discoverRepos([parent]);
        const subs = repos.filter(r => at(r) === join(parent, 'libs', 'my lib'));
        expect(subs).toHaveLength(1);
        expect(subs[0].type).toBe('submodule');
      } finally {
        rmSync(library, { recursive: true, force: true });
      }
    });
  });

  describe('submodule listing', () => {
    let library: string;
    beforeEach(() => {
      library = realpathSync.native(mkdtempSync(join(tmpdir(), 'ggp-sub-lib-')));
      initRepo(library);
    });
    afterEach(() => { rmSync(library, { recursive: true, force: true }); });

    const addSub = (repo: string, source: string, dir: string) => {
      git(repo, ['-c', 'protocol.file.allow=always', 'submodule', 'add', pathToFileURL(source).href, dir]);
      git(repo, ['commit', '-m', `add ${dir}`]);
    };
    const subPaths = (repos: { path: string; type: string }[]) =>
      repos.filter(r => r.type === 'submodule').map(at).sort();

    it('finds the submodules of an initialized submodule', async () => {
      const mid = join(root, 'mid');
      initRepo(mid);
      addSub(mid, library, 'vendor/inner');
      const parent = join(root, 'parent');
      initRepo(parent);
      git(parent, ['-c', 'protocol.file.allow=always', 'submodule', 'add', pathToFileURL(mid).href, 'vendor/mid']);
      git(parent, ['-c', 'protocol.file.allow=always', 'submodule', 'update', '--init', '--recursive']);
      git(parent, ['commit', '-m', 'add mid']);
      const repos = await RepoDiscoveryService.discoverRepos([parent]);
      expect(subPaths(repos)).toEqual([join(parent, 'vendor', 'mid'), join(parent, 'vendor', 'mid', 'vendor', 'inner')]);
    });

    it('lists an uninitialized submodule', async () => {
      const origin = join(root, 'origin');
      initRepo(origin);
      addSub(origin, library, 'vendor/lib');
      const clone = join(root, 'clone');
      git(root, ['clone', '-q', origin, clone]);
      const repos = await RepoDiscoveryService.discoverRepos([clone]);
      expect(subPaths(repos)).toEqual([join(clone, 'vendor', 'lib')]);
    });

    it('keeps the other submodules when a gitlink has no .gitmodules entry', async () => {
      // `git submodule status` fails outright on such a gitlink, which used to
      // hide every submodule of the repo.
      const parent = join(root, 'parent');
      initRepo(parent);
      addSub(parent, library, 'vendor/lib');
      git(parent, ['update-index', '--add', '--cacheinfo', `160000,${git(library, ['rev-parse', 'HEAD']).trim()},vendor/orphan`]);
      const repos = await RepoDiscoveryService.discoverRepos([parent]);
      expect(subPaths(repos)).toEqual([join(parent, 'vendor', 'lib')]);
    });

    it('skips a .gitmodules entry whose gitlink was removed', async () => {
      const parent = join(root, 'parent');
      initRepo(parent);
      addSub(parent, library, 'vendor/lib');
      git(parent, ['config', '--file', '.gitmodules', 'submodule.gone.path', 'vendor/gone']);
      git(parent, ['config', '--file', '.gitmodules', 'submodule.gone.url', 'file:///nowhere']);
      const repos = await RepoDiscoveryService.discoverRepos([parent]);
      expect(subPaths(repos)).toEqual([join(parent, 'vendor', 'lib')]);
    });
  });

  describe('caching', () => {
    it('returns the same array instance for identical folderPaths', async () => {
      initRepo(root);
      const first = await RepoDiscoveryService.discoverRepos([root]);
      const second = await RepoDiscoveryService.discoverRepos([root]);
      // Cache hit: same reference, not just equal contents.
      expect(second).toBe(first);
    });

    it('cache key is order-independent (folderPaths are sorted)', async () => {
      const a = join(root, 'a');
      const b = join(root, 'b');
      initRepo(a);
      initRepo(b);
      const first = await RepoDiscoveryService.discoverRepos([a, b]);
      const second = await RepoDiscoveryService.discoverRepos([b, a]);
      expect(second).toBe(first);
    });

    it('keeps the answer for each set of folders, so two callers scanning different sets do not push each other out', async () => {
      const a = join(root, 'a');
      const b = join(root, 'b');
      initRepo(a);
      initRepo(b);
      const onlyA = await RepoDiscoveryService.discoverRepos([a]);
      const both = await RepoDiscoveryService.discoverRepos([a, b]);
      expect(await RepoDiscoveryService.discoverRepos([a])).toBe(onlyA);
      expect(await RepoDiscoveryService.discoverRepos([b, a])).toBe(both);
    });

    it('shares one scan between concurrent callers', async () => {
      initRepo(root);
      const [first, second] = await Promise.all([
        RepoDiscoveryService.discoverRepos([root]),
        RepoDiscoveryService.discoverRepos([root]),
      ]);
      expect(second).toBe(first);
    });

    it('clearCache() during a scan starts a fresh one for the next caller', async () => {
      initRepo(root);
      const inFlight = RepoDiscoveryService.discoverRepos([root]);
      RepoDiscoveryService.clearCache();
      const fresh = RepoDiscoveryService.discoverRepos([root]);
      const [a, b] = await Promise.all([inFlight, fresh]);
      expect(b).not.toBe(a);
      expect(await RepoDiscoveryService.discoverRepos([root])).toBe(b);
    });

    it('clearCache() forces a fresh discovery', async () => {
      initRepo(root);
      const first = await RepoDiscoveryService.discoverRepos([root]);
      RepoDiscoveryService.clearCache();
      const second = await RepoDiscoveryService.discoverRepos([root]);
      expect(second).not.toBe(first);
      expect(second).toEqual(first); // but same content
    });
  });

  describe('name deduplication', () => {
    it('prepends parent dir to disambiguate same-named repos', async () => {
      // Two repos both named "pkg" should get distinct display names by
      // prepending parent directories.
      const left = join(root, 'projects-a', 'pkg');
      const right = join(root, 'projects-b', 'pkg');
      initRepo(left);
      initRepo(right);

      const repos = await RepoDiscoveryService.discoverRepos([root]);
      const matches = repos.filter(r => at(r) === left || at(r) === right);
      expect(matches).toHaveLength(2);
      // After dedupe their names must differ.
      const names = matches.map(r => r.name);
      expect(new Set(names).size).toBe(2);
      expect(names.every(n => n.includes('pkg'))).toBe(true);
    });
  });

  describe('sorting', () => {
    it('orders root < nested < submodule, then alphabetical by name', async () => {
      initRepo(root);
      initRepo(join(root, 'z-nested'));
      initRepo(join(root, 'a-nested'));

      const repos = await RepoDiscoveryService.discoverRepos([root]);
      // Root first
      expect(repos[0].type).toBe('root');
      // Nested entries sorted alphabetically
      const nested = repos.filter(r => r.type === 'nested');
      expect(nested.map(r => r.name)).toEqual(['a-nested', 'z-nested']);
    });
  });

  describe('error handling', () => {
    it('returns empty repo list when a workspace folder does not exist', async () => {
      const repos = await RepoDiscoveryService.discoverRepos([
        join(root, 'does-not-exist'),
      ]);
      expect(repos).toEqual([]);
    });

    it('skips a workspace folder with a fake .git file (not a real repo)', async () => {
      // Create a `.git` file that doesn't point anywhere — git rev-parse will fail.
      mkdirSync(join(root, 'fake'), { recursive: true });
      writeFileSync(join(root, 'fake/.git'), 'gitdir: /nowhere\n');
      const repos = await RepoDiscoveryService.discoverRepos([join(root, 'fake')]);
      expect(repos.filter(r => r.type === 'root')).toEqual([]);
    });

    it('ignores false-positive .git directory (not a real git repo)', async () => {
      // A folder named `.git` that is not actually a git repo metadata dir.
      mkdirSync(join(root, 'child/.git/objects'), { recursive: true });
      // Add a regular file so it looks like an unintialised .git dir
      writeFileSync(join(root, 'child/.git/HEAD'), 'garbage\n');
      initRepo(root);
      const repos = await RepoDiscoveryService.discoverRepos([root]);
      // The fake child should not show up as a nested repo
      expect(repos.find(r => r.path.endsWith('child'))).toBeUndefined();
    });

    it('returns empty when discoverRepos is called with no workspace folders', async () => {
      const repos = await RepoDiscoveryService.discoverRepos([]);
      expect(repos).toEqual([]);
    });
  });
});
