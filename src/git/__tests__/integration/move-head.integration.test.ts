import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GitService } from '../../git-service';
import { moveHead } from '../../move-head';
import { commit, createTempRepo, runGit, type TempRepo } from './helpers';

describe('moveHead', () => {
  let repo: TempRepo;
  let svc: GitService;
  const git = (...args: string[]) => runGit(repo.path, args);

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'one', { 'a.txt': '1\n' });
    git('branch', '-M', 'main');
    git('branch', 'older');
    commit(repo.path, 'two', { 'a.txt': '2\n' });
    for (const name of ['a', 'z/b', 'zz', 'a-b']) git('branch', name);
    git('tag', 'v1');
    git('tag', '-a', 'v2', '-m', 'v2');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('update-ref', 'refs/remotes/origin/x', 'HEAD');
  });
  afterEach(() => repo.cleanup());

  const read = async () => ({ commits: await svc.log(), branches: await svc.branches(), head: await svc.head() });

  it.each([
    ['on the same commit', 'main', 'z/b'],
    ['back to the first name of several', 'zz', 'a'],
    ['to another commit', 'a-b', 'older'],
    ['from another commit', 'older', 'main'],
  ])('gives what git does after a checkout %s', async (_name, from, to) => {
    git('checkout', '-q', from);
    const before = await read();
    git('checkout', '-q', to);
    svc.invalidateReads();
    expect(moveHead(before.commits, before.branches, to)).toEqual(await read());
  });

  it('leaves the rest to git', async () => {
    const { commits, branches } = await read();
    expect(moveHead(commits, branches, 'main'), 'HEAD already').toBeNull();
    expect(moveHead(commits, branches, 'origin/x'), 'makes a branch').toBeNull();
    expect(moveHead(commits, branches, 'refs/tags/v1'), 'detaches').toBeNull();
    expect(moveHead(commits.slice(0, 1), branches, 'older'), 'not loaded').toBeNull();
    git('checkout', '-q', '--detach');
    expect(moveHead(commits, await svc.branches(), 'older'), 'was detached').toBeNull();
    git('checkout', '-q', 'main');
    git('rm', '-q', '--cached', 'a.txt');
    svc.invalidateReads();
    expect(moveHead(await svc.log(), branches, 'older'), 'uncommitted changes').toBeNull();
  });

});
