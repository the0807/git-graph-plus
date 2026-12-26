import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, head, runGit } from './helpers';

const TEXT = 'one\ntwo\nthree\nfour\nfive\n';

describe('file history', () => {
  let repo: TempRepo;
  let svc: GitService;
  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  it('follows a file across renames, with its path in each commit', async () => {
    const added = commit(repo.path, 'add', { '옛 이름.txt': TEXT });
    commit(repo.path, 'unrelated', { 'b.txt': 'b\n' });
    runGit(repo.path, ['mv', '옛 이름.txt', 'new[1].txt']);
    const renamed = commit(repo.path, 'rename', {});
    const changed = commit(repo.path, 'change', { 'new[1].txt': `${TEXT}six\n` });
    // Would match new[1].txt read as a pattern.
    commit(repo.path, 'lookalike', { 'new1.txt': 'x\n' });
    expect(await svc.fileHistory('new[1].txt')).toEqual({
      hashes: [changed, renamed, added],
      paths: { [changed]: 'new[1].txt', [renamed]: 'new[1].txt', [added]: '옛 이름.txt' },
      truncated: false,
    });
    const cut = await svc.fileHistory('new[1].txt', undefined, 2);
    expect([cut.hashes, Object.keys(cut.paths), cut.truncated]).toEqual([[changed, renamed], [changed, renamed], true]);
  });

  it('starts from the commit it was opened from too, which HEAD may not have', async () => {
    commit(repo.path, 'base', { 'a.txt': 'a\n' });
    runGit(repo.path, ['checkout', '-q', '-b', 'topic']);
    const added = commit(repo.path, 'add', { 'topic.txt': TEXT });
    runGit(repo.path, ['checkout', '-q', 'main']);
    expect((await svc.fileHistory('topic.txt')).hashes).toEqual([]);
    expect((await svc.fileHistory('topic.txt', added)).hashes).toEqual([added]);
  });

  it('refuses a path outside the repository and a commit that reads as an option', async () => {
    commit(repo.path, 'base', { 'a.txt': 'a\n' });
    await expect(svc.fileHistory('../a.txt', head(repo.path))).rejects.toThrow('Unsafe path');
    await expect(svc.fileHistory('a.txt', '--all')).rejects.toThrow("must not start with '-'");
  });
});
