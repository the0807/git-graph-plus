import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import { GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, runGit } from './helpers';

/** git-lfs is optional: without it its tests skip rather than fail. */
const hasLfs = (() => {
  try {
    runGit(process.cwd(), ['lfs', 'version']);
    return true;
  } catch {
    return false;
  }
})();

describe('GitService integration — submodule', () => {
  let parent: TempRepo;
  let library: TempRepo;

  beforeEach(() => {
    parent = createTempRepo();
    library = createTempRepo();

    commit(library.path, 'lib v1', { 'lib.txt': 'v1\n' });
    commit(parent.path, 'init', { 'README.md': 'r\n' });
    // protocol.file.allow=always required since CVE-2022-39253.
    runGit(parent.path, [
      '-c', 'protocol.file.allow=always',
      'submodule', 'add', pathToFileURL(library.path).href, 'libs/lib',
    ]);
    runGit(parent.path, ['commit', '-m', 'add submodule']);
  });
  afterEach(() => {
    parent.cleanup();
    library.cleanup();
  });

  // Regression: in a submodule `.git` is a file pointing at the real gitdir,
  // not a directory. Writing the rebase-todo into `<repo>/.git/...` or probing
  // `<repo>/.git/rebase-merge` failed with ENOTDIR / missed the paused state.
  describe('interactiveRebase', () => {
    let subPath: string;
    let subSvc: GitService;

    beforeEach(() => {
      subPath = join(parent.path, 'libs', 'lib');
      subSvc = new GitService(subPath);
      // The submodule *clone* inherits no identity, and GitService spawns git
      // with the ambient environment — so a rebase that re-creates commits
      // would fail with "Committer identity unknown" on a machine without a
      // global git identity (e.g. CI). Configure it locally like createTempRepo.
      runGit(subPath, ['config', 'user.name', 'Test User']);
      runGit(subPath, ['config', 'user.email', 'test@example.com']);
      runGit(subPath, ['config', 'commit.gpgsign', 'false']);
    });

    it('reorders commits in a submodule working tree', async () => {
      const base = runGit(subPath, ['rev-parse', 'HEAD']).trim();
      const c1 = commit(subPath, 'sub A', { 'a.txt': 'A\n' });
      const c2 = commit(subPath, 'sub B', { 'b.txt': 'B\n' });

      await subSvc.interactiveRebase(base, [
        { action: 'pick', hash: c2, subject: 'sub B' },
        { action: 'pick', hash: c1, subject: 'sub A' },
      ]);

      const subjects = runGit(subPath, ['log', '--format=%s', `${base}..HEAD`])
        .trim().split('\n');
      // git log is reverse-chrono, so newest first.
      expect(subjects[0]).toBe('sub A');
      expect(subjects[1]).toBe('sub B');
    });

    it('detects the paused rebase state when a submodule replay conflicts', async () => {
      const base = runGit(subPath, ['rev-parse', 'HEAD']).trim();
      // c1 adds conflict.txt and c2 edits it; picking c2 first makes git stop
      // with a modify/delete conflict, leaving rebase-merge in the submodule's
      // real gitdir.
      const c1 = commit(subPath, 'set to 2', { 'conflict.txt': '2\n' });
      const c2 = commit(subPath, 'set to 3', { 'conflict.txt': '3\n' });

      await expect(subSvc.interactiveRebase(base, [
        { action: 'pick', hash: c2, subject: 'set to 3' },
        { action: 'pick', hash: c1, subject: 'set to 2' },
      ])).resolves.toBeUndefined();

      expect((await subSvc.getOperationState()).type).toBe('rebase');

      await subSvc.abortOperation();
      expect((await subSvc.getOperationState()).type).toBeNull();
    });
  });
});

// LFS catch-path checks run regardless of whether git-lfs is installed —
// in a plain repo with no LFS tracking, both calls should resolve to [].
describe('GitService integration — LFS in a non-LFS repo', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'init', { 'a.txt': 'a\n' });
  });
  afterEach(() => repo.cleanup());

  it('lists no LFS files and no locks', async () => {
    expect(await svc.lfsLsFiles()).toEqual([]);
    expect(await svc.lfsLocks()).toEqual([]);
  });

  it('leaves the config of the repository as it is', async () => {
    const config = join(repo.path, '.git', 'config');
    const before = readFileSync(config, 'utf8');
    await svc.lfsLsFiles();
    expect(readFileSync(config, 'utf8')).toBe(before);
  });
});

describe.skipIf(!hasLfs)('GitService integration — Git LFS', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    runGit(repo.path, ['lfs', 'install', '--local']);
    runGit(repo.path, ['lfs', 'track', '*.bin']);
    runGit(repo.path, ['add', '.gitattributes']);
    runGit(repo.path, ['commit', '-m', 'track lfs']);
    writeFileSync(join(repo.path, 'data.bin'), Buffer.from([0, 1, 2, 3, 4, 5]));
    runGit(repo.path, ['add', 'data.bin']);
    runGit(repo.path, ['commit', '-m', 'add binary']);
  });
  afterEach(() => repo.cleanup());

  it('finds them by an attribute that is only in .git/info/attributes', async () => {
    runGit(repo.path, ['rm', '-q', '.gitattributes']);
    writeFileSync(join(repo.path, '.git', 'info', 'attributes'), '*.bin filter=lfs diff=lfs merge=lfs -text\n');
    expect((await svc.lfsLsFiles()).map(f => f.path)).toEqual(['data.bin']);
  });

  it('lists the tracked LFS files with their oid, and no locks without a server', async () => {
    const files = await svc.lfsLsFiles();
    const bin = files.find(f => f.path === 'data.bin');
    expect(bin).toBeDefined();
    expect(bin?.oid).toMatch(/^[0-9a-f]+$/);
    expect(await svc.lfsLocks()).toEqual([]);
  });
});
