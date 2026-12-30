import { mkdirSync, renameSync, writeFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GitService } from '../../git-service';
import type { FileLines } from '../../types';
import { commit, createTempRepo, runGit, type TempRepo } from './helpers';

const lines = (n: number, text = 'line') => Array.from({ length: n }, (_, i) => `${text} ${i}\n`).join('');

describe('the lines files gained and lost', () => {
  let repo: TempRepo;
  let svc: GitService;
  const write = (path: string, content: string | Buffer) => writeFileSync(join(repo.path, path), content);
  const head = () => runGit(repo.path, ['rev-parse', 'HEAD']).trim();
  const byPath = (counts: FileLines[]) => Object.fromEntries(counts.map(f => [(f.staged ? 'staged ' : '') + f.path, `+${f.added} -${f.deleted}`]));

  beforeEach(() => {
    repo = createTempRepo();
    commit(repo.path, 'init', { 'a.txt': lines(10), 'old.txt': lines(20, 'moved') });
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  it('are counted for a first commit and one after it, renames, odd names and binary files included', async () => {
    expect(byPath(await svc.commitLines(head()))).toEqual({ 'a.txt': '+10 -0', 'old.txt': '+20 -0' });

    renameSync(join(repo.path, 'old.txt'), join(repo.path, 'new.txt'));
    write('new.txt', lines(20, 'moved') + 'one more\n');
    write('a.txt', lines(8));
    write('b [x] 한글.txt', 'no newline at the end');
    write('pic.png', Buffer.from([0, 1, 2, 0, 255]));
    runGit(repo.path, ['add', '-A']);
    runGit(repo.path, ['commit', '-qm', 'second']);

    const counts = await svc.commitLines(head());
    expect(byPath(counts)).toEqual({ 'a.txt': '+0 -2', 'new.txt': '+1 -0', 'b [x] 한글.txt': '+1 -0' });
    // Each is of a file in the list.
    const listed = (await svc.showCommitFiles(head())).map(f => f.path);
    expect(listed).toEqual(expect.arrayContaining(counts.map(f => f.path)));
    expect(byPath(await svc.comparedLines('HEAD~1', 'HEAD'))).toEqual(byPath(counts));
  });

  it('are what a merge brought in, and a stash with its untracked files', async () => {
    runGit(repo.path, ['checkout', '-qb', 'feature']);
    commit(repo.path, 'on feature', { 'f.txt': lines(3) });
    runGit(repo.path, ['checkout', '-q', 'main']);
    commit(repo.path, 'on main', { 'm.txt': lines(5) });
    runGit(repo.path, ['merge', '-q', '--no-ff', '-m', 'merge', 'feature']);
    expect(byPath(await svc.commitLines(head()))).toEqual({ 'f.txt': '+3 -0' });

    write('a.txt', lines(12));
    write('fresh.txt', lines(4));
    runGit(repo.path, ['stash', 'push', '-q', '-u']);
    const stash = runGit(repo.path, ['rev-parse', 'stash@{0}']).trim();
    expect(byPath(await svc.commitLines(stash))).toEqual({ 'a.txt': '+2 -0', 'fresh.txt': '+4 -0' });
    expect(byPath(await svc.multiCommitLines([stash, head()]))).toEqual({ 'a.txt': '+2 -0', 'fresh.txt': '+4 -0', 'f.txt': '+3 -0' });
  });

  it('are added up for several commits', async () => {
    const first = head();
    commit(repo.path, 'more', { 'a.txt': lines(12) });
    const second = head();
    commit(repo.path, 'less', { 'a.txt': lines(9), 'c.txt': lines(1) });
    expect(byPath(await svc.multiCommitLines([head(), second, first]))).toEqual({ 'a.txt': '+12 -3', 'old.txt': '+20 -0', 'c.txt': '+1 -0' });
  });

  it('are told apart for what is staged and what is not, untracked files included', async () => {
    write('.gitignore', 'ignored.txt\n');
    commit(repo.path, 'ignore', {});
    write('a.txt', lines(11));
    runGit(repo.path, ['add', 'a.txt']);
    write('a.txt', lines(13));
    mkdirSync(join(repo.path, 'sub'));
    write('sub/a [b] 한글.txt', 'fresh\n\nno newline');
    write('empty.txt', '');
    write('pic.png', Buffer.from([0, 1, 2, 0, 255]));
    write('ignored.txt', lines(9));

    expect(byPath(await svc.uncommittedLines())).toEqual({ 'staged a.txt': '+1 -0', 'a.txt': '+2 -0', 'sub/a [b] 한글.txt': '+3 -0' });
    expect(byPath(await svc.comparedLines('HEAD'))).toEqual({ 'a.txt': '+3 -0' });
  });

  it('are counted for untracked files where git goes into submodules by itself', async () => {
    runGit(repo.path, ['config', 'submodule.recurse', 'true']);
    write('fresh.txt', lines(4));
    expect(byPath(await svc.uncommittedLines())).toEqual({ 'fresh.txt': '+4 -0' });
  });

  it('are none where only empty and binary files are new', async () => {
    write('empty.txt', '');
    expect(await svc.uncommittedLines()).toEqual([]);
  });
});
