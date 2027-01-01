import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, runGit } from './helpers';

describe('cleaning up branches', () => {
  let repo: TempRepo;
  let remote: TempRepo;
  let svc: GitService;
  const git = (...args: string[]) => runGit(repo.path, args).trim();
  const names = (list: Array<{ name: string }>) => list.map(b => b.name);
  const local = () => git('for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads').split('\n');
  const branchWith = (name: string, file: string) => {
    git('checkout', '-q', '-b', name, 'main');
    commit(repo.path, name, { [file]: '1\n' });
    git('checkout', '-q', 'main');
  };

  beforeEach(() => {
    repo = createTempRepo();
    remote = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'one', { 'a.txt': '1\n' });
    runGit(remote.path, ['checkout', '-q', '--orphan', 'unused']);
    git('remote', 'add', 'origin', remote.path);
    git('push', '-q', '-u', 'origin', 'main');
  });
  afterEach(() => { repo.cleanup(); remote.cleanup(); });

  it('lists merged branches and those whose upstream is gone, with what only they have', async () => {
    branchWith('feat/merged', 'm.txt');
    git('merge', '-q', '--no-ff', '-m', 'merge', 'feat/merged');
    branchWith('squashed', 's.txt');
    git('push', '-q', '-u', 'origin', 'squashed');
    git('push', '-q', 'origin', '--delete', 'squashed');
    branchWith('active', 'x.txt');
    const dateOf = (field: string) => git('for-each-ref', `--format=%(${field}:iso-strict)`, 'refs/heads/squashed');
    const by = { author: 'Test Author', authorEmail: 'author@example.com', authorDate: dateOf('authordate'), committerDate: dateOf('committerdate') };
    const cleanup = await svc.branchCleanup();
    expect(cleanup).toEqual({
      base: 'main',
      merged: [{ name: 'feat/merged', hash: git('rev-parse', 'feat/merged'), subject: 'feat/merged', ...by, atBase: false }],
      gone: [{ name: 'squashed', hash: git('rev-parse', 'squashed'), subject: 'squashed', ...by, unmerged: 1 }],
    });
  });

  it('takes a branch merged on the remote, but not pulled yet, for merged', async () => {
    branchWith('feat', 'f.txt');
    git('push', '-q', 'origin', 'feat:main');
    expect(names((await svc.branchCleanup()).merged)).toEqual(['feat']);
  });

  it('tells a branch on the same commit as the default branch or its upstream, as a new one is', async () => {
    git('branch', 'old');
    branchWith('feat', 'f.txt');
    git('push', '-q', 'origin', 'feat:main');
    commit(repo.path, 'two', { 'b.txt': '1\n' });
    git('branch', 'new');
    const { merged } = await svc.branchCleanup();
    expect(merged.map(b => [b.name, b.atBase])).toEqual([['feat', true], ['new', true], ['old', false]]);
  });

  it('leaves out the current branch, long-lived ones and those checked out in a worktree', async () => {
    for (const name of ['develop', 'staging', 'in-wt', 'old']) git('branch', name);
    git('config', 'gitflow.version', '1.0');
    git('config', 'gitflow.branch.staging.type', 'base');
    git('config', 'gitflow.branch.feature.type', 'topic');
    git('config', 'gitflow.branch.feature.parent', 'staging');
    git('worktree', 'add', '-q', `${remote.path}/wt`, 'in-wt');
    git('checkout', '-q', '-b', 'current');
    expect(names((await svc.branchCleanup()).merged)).toEqual(['old']);
  });

  it('lists only branches with a gone upstream when there is no default branch', async () => {
    git('branch', '-m', 'main', 'trunk');
    git('branch', 'other');
    expect(await svc.branchCleanup()).toEqual({ base: null, merged: [], gone: [] });
  });

  it('names the branches that go on after a merge, whatever the default one is called', async () => {
    git('branch', 'trunk');
    git('push', '-q', 'origin', 'trunk');
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
    expect([...await svc.longLivedBranches()]).toEqual(expect.arrayContaining(['main', 'master', 'develop', 'trunk']));
  });

  it('deletes what was picked, except a branch that moved since or is in use', async () => {
    for (const name of ['a', 'b', 'moved', 'used']) git('branch', name);
    const { merged } = await svc.branchCleanup();
    git('checkout', '-q', 'moved');
    commit(repo.path, 'more', { 'more.txt': '1\n' });
    git('checkout', '-q', 'used');
    expect(await svc.deleteBranches(merged)).toEqual({ deleted: ['a', 'b'], kept: ['moved', 'used'] });
    expect(local()).toEqual(['main', 'moved', 'used']);
  });
});
