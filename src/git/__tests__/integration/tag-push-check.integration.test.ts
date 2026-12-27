import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GitService } from '../../git-service';
import { commit, createTempRepo, head, runGit, type TempRepo } from './helpers';

describe('pushing a tag whose commit a remote lacks', () => {
  let repo: TempRepo;
  let origin: TempRepo;
  let fork: TempRepo;
  let svc: GitService;
  let first: string;
  const refs = (remote: TempRepo) => runGit(remote.path, ['for-each-ref', '--format=%(refname) %(objectname)']).trim().split('\n').filter(Boolean);

  beforeEach(() => {
    repo = createTempRepo();
    origin = createTempRepo({ bare: true });
    fork = createTempRepo({ bare: true });
    commit(repo.path, 'base', { 'a.txt': 'a\n' });
    runGit(repo.path, ['branch', '-M', 'main']);
    runGit(repo.path, ['remote', 'add', 'origin', origin.path]);
    runGit(repo.path, ['remote', 'add', 'fork', fork.path]);
    runGit(repo.path, ['push', '-q', 'origin', 'main']);
    // A branch no remote has, which isn't the one checked out.
    runGit(repo.path, ['checkout', '-q', '-b', 'feature/x']);
    first = commit(repo.path, 'one', { 'b.txt': 'b\n' });
    commit(repo.path, 'two', { 'c.txt': 'c\n' });
    runGit(repo.path, ['checkout', '-q', 'main']);
    svc = new GitService(repo.path);
  });
  afterEach(() => { for (const r of [repo, origin, fork]) r.cleanup(); });

  it('counts what each remote lacks and names the local branches with the commit', async () => {
    expect(await svc.tagPushCheck(first, ['origin', 'fork'])).toEqual({
      missingOn: [{ remote: 'origin', commits: 1 }, { remote: 'fork', commits: 2 }], branches: ['feature/x'],
    });
    // An annotated tag stands for its commit.
    runGit(repo.path, ['tag', '-a', 'v1', '-m', 'notes', first]);
    expect((await svc.tagPushCheck('refs/tags/v1', ['origin'])).branches).toEqual(['feature/x']);
    // The branch checked out comes first, whatever its name.
    runGit(repo.path, ['checkout', '-q', '-b', 'zz', 'feature/x']);
    expect((await svc.tagPushCheck(first, ['origin'])).branches).toEqual(['zz', 'feature/x']);
    expect(await svc.tagPushCheck(head(repo.path), ['origin'])).toMatchObject({ missingOn: [{ commits: 2 }] });
    expect(await svc.tagPushCheck('main', ['origin'])).toEqual({ missingOn: [], branches: [] });
    await expect(svc.tagPushCheck('--all', ['origin'])).rejects.toThrow();
  });

  it('pushCommit pushes a branch that is not checked out only up to the commit', async () => {
    await svc.pushCommit(first, 'origin', { branch: 'feature/x' });
    expect(refs(origin)).toEqual([`refs/heads/feature/x ${first}`, `refs/heads/main ${head(repo.path)}`]);
    // To its upstream, which has another name.
    runGit(repo.path, ['push', '-q', 'fork', `${first}:refs/heads/theirs`]);
    runGit(repo.path, ['branch', '-q', '--set-upstream-to=fork/theirs', 'feature/x']);
    runGit(repo.path, ['config', 'push.default', 'upstream']);
    svc = new GitService(repo.path);
    const tip = runGit(repo.path, ['rev-parse', 'feature/x']).trim();
    await svc.pushCommit(tip, undefined, { branch: 'feature/x' });
    expect(refs(fork)).toEqual([`refs/heads/theirs ${tip}`]);
  });
});
