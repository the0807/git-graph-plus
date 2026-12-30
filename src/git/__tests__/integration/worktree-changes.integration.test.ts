import { mkdirSync, renameSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GitService } from '../../git-service';
import { commit, createTempRepo, runGit, type TempRepo } from './helpers';

describe('the uncommitted changes of a worktree', () => {
  let repo: TempRepo;
  let svc: GitService;
  let dir: string;

  beforeEach(() => {
    repo = createTempRepo();
    commit(repo.path, 'init', { 'a.txt': 'one\n', 'gone.txt': 'x\n', 'old.txt': 'some text\nthat stays\n' });
    dir = join(repo.path, 'wt');
    runGit(repo.path, ['worktree', 'add', '-q', '-b', 'feature', dir]);
    svc = new GitService(dir);
  });
  afterEach(() => repo.cleanup());

  it('are none in a clean one', async () => {
    expect(await svc.uncommittedChanges()).toEqual({ staged: 0, unstaged: 0, files: [] });
  });

  it('are listed as staged and not, each with its own diff', async () => {
    writeFileSync(join(dir, 'a.txt'), 'two\n');
    runGit(dir, ['add', 'a.txt']);
    writeFileSync(join(dir, 'a.txt'), 'three\n');
    rmSync(join(dir, 'gone.txt'));
    renameSync(join(dir, 'old.txt'), join(dir, 'new.txt'));
    runGit(dir, ['add', '-A', 'old.txt', 'new.txt']);
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'sub', 'a [b] 한글.txt'), 'fresh\nlines\n');

    const { staged, unstaged, files } = await svc.uncommittedChanges();
    expect({ staged, unstaged }).toEqual({ staged: 2, unstaged: 3 });
    expect(files).toEqual([
      { path: 'a.txt', status: 'M', staged: true }, { path: 'new.txt', status: 'R', oldPath: 'old.txt', staged: true },
      { path: 'a.txt', status: 'M', staged: false }, { path: 'gone.txt', status: 'D', staged: false },
      { path: 'sub/a [b] 한글.txt', status: 'A', staged: false },
    ]);

    const lines = async (file: string, isStaged: boolean, oldPath?: string) =>
      (await svc.uncommittedFileDiff(file, isStaged, oldPath)).flatMap(d => d.hunks.flatMap(h => h.lines.map(l => `${l.type} ${l.content}`)));
    expect(await lines('a.txt', true)).toEqual(['delete one', 'add two']);
    expect(await lines('a.txt', false)).toEqual(['delete two', 'add three']);
    expect((await svc.uncommittedFileDiff('a.txt', false))[0].content).toMatchObject({ oldText: 'two\n', newText: 'three\n' });
    expect(await lines('gone.txt', false)).toEqual(['delete x']);
    expect(await svc.uncommittedFileDiff('new.txt', true, 'old.txt')).toMatchObject([{ file: 'new.txt', hunks: [] }]);
    expect(await lines('sub/a [b] 한글.txt', false)).toEqual(['add fresh', 'add lines']);
    expect((await svc.uncommittedFileDiff('sub/a [b] 한글.txt', false))[0].content).toMatchObject({ oldText: '', newText: 'fresh\nlines\n' });
  });

  it('show a file in conflict against HEAD', async () => {
    writeFileSync(join(dir, 'a.txt'), 'mine\n');
    runGit(dir, ['commit', '-qam', 'mine']);
    commit(repo.path, 'theirs', { 'a.txt': 'theirs\n' });
    try { runGit(dir, ['merge', 'main']); } catch { /* the conflict */ }
    const { files } = await svc.uncommittedChanges();
    expect(files.filter(f => f.path === 'a.txt').map(f => f.status)).toEqual(['U', 'U']);
    expect((await svc.uncommittedFileDiff('a.txt', true))[0].hunks).toHaveLength(1);
  });

  it('come with the branch that is being rebased there', async () => {
    writeFileSync(join(dir, 'a.txt'), 'mine\n');
    runGit(dir, ['commit', '-qam', 'mine']);
    commit(repo.path, 'theirs', { 'a.txt': 'theirs\n' });
    expect(await svc.rebaseInProgress()).toBeNull();
    for (const backend of ['--merge', '--apply']) {
      expect(() => runGit(dir, ['rebase', backend, 'main'])).toThrow();
      expect((await svc.worktreeList()).find(w => !w.isMain)).toMatchObject({ branch: '', detached: true });
      expect(await svc.rebaseInProgress(), backend).toEqual({ branch: 'feature' });
      runGit(dir, ['rebase', '--abort']);
    }
    runGit(dir, ['checkout', '-q', '--detach']);
    expect(() => runGit(dir, ['rebase', 'main'])).toThrow();
    expect(await svc.rebaseInProgress()).toEqual({ branch: null });
  });

  it('that are staged can be read from the open repository, also in a folder', async () => {
    mkdirSync(join(dir, 'x', 'y'), { recursive: true });
    writeFileSync(join(dir, 'x', 'y', 'f.txt'), 'staged\n');
    runGit(dir, ['add', '.']);
    writeFileSync(join(dir, 'x', 'y', 'f.txt'), 'later\n');
    const tree = await svc.indexTreeOf('x/y/f.txt');
    expect(runGit(repo.path, ['show', `${tree}:x/y/f.txt`])).toBe('staged\n');
    expect(await svc.indexTreeOf('nothing.txt')).toBe(await svc.getEmptyTreeRef());
  });

  it('say that a new binary file is one, and have no diff for a file without a change', async () => {
    writeFileSync(join(dir, 'x.bin'), Buffer.from([0, 1, 2, 0]));
    expect((await svc.uncommittedFileDiff('x.bin', false))[0]).toMatchObject({ isBinary: true });
    expect(await svc.uncommittedFileDiff('a.txt', false)).toEqual([]);
    expect(await svc.uncommittedFileDiff('a.txt', true)).toEqual([]);
  });
});
