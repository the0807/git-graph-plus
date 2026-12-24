import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GitService } from '../../git-service';
import type { FlowInitOptions } from '../../types';
import { commit, createTempRepo, runGit, type TempRepo } from './helpers';

const hasFlowNext = (() => {
  try {
    return runGit(process.cwd(), ['flow', 'version']).includes('git-flow-next');
  } catch {
    return false;
  }
})();

const FLOW: FlowInitOptions = {
  workflow: 'classic',
  branches: { production: 'main', develop: 'develop' },
  prefixes: { feature: 'feature/', bugfix: 'bugfix/', release: 'release/', hotfix: 'hotfix/', support: 'support/' },
  versionTagPrefix: '',
};

// No remote is called `origin`: everything that takes one has to find it.
describe.each([[['origin1']], [['origin1', 'origin2']]])('GitService integration — remotes named %j', (names) => {
  let repo: TempRepo;
  let svc: GitService;
  let remotes: Record<string, TempRepo>;

  const refs = (remote: string) =>
    runGit(remotes[remote].path, ['for-each-ref', '--format=%(refname)']).trim().split('\n').filter(Boolean);
  const last = names[names.length - 1];

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commit(repo.path, 'init', { 'a.txt': '1\n' });
    remotes = {};
    for (const name of names) {
      remotes[name] = createTempRepo({ bare: true });
      runGit(repo.path, ['remote', 'add', name, remotes[name].path]);
    }
  });
  afterEach(() => { repo.cleanup(); Object.values(remotes).forEach(r => r.cleanup()); });

  it('pushes, fetches and pulls on the remote named', async () => {
    await svc.push(last, 'main', { setUpstream: true });
    expect(refs(last)).toEqual(['refs/heads/main']);
    expect((await svc.branches()).find(b => b.current)?.upstream).toBe(`${last}/main`);

    // Someone else's commit on that remote.
    const other = runGit(remotes[last].path, ['commit-tree', 'main^{tree}', '-p', 'main', '-m', 'theirs']).trim();
    runGit(remotes[last].path, ['update-ref', 'refs/heads/main', other]);
    await svc.fetch(last, { prune: true });
    expect((await svc.branches()).find(b => b.current)?.behind).toBe(1);
    await svc.pull();
    expect(runGit(repo.path, ['rev-parse', 'HEAD']).trim()).toBe(other);

    // With an upstream, a push that names no remote knows where to go.
    commit(repo.path, 'mine', { 'a.txt': '2\n' });
    expect(await svc.pushCurrentBranch()).toEqual({ pushed: true });
    expect(runGit(remotes[last].path, ['rev-parse', 'main'])).toBe(runGit(repo.path, ['rev-parse', 'HEAD']));
  });

  it('publishes a new branch on the only remote, and asks when there are several', async () => {
    runGit(repo.path, ['branch', 'topic']);
    const outcome = await svc.publishBranch('topic');
    expect(outcome).toEqual(names.length === 1 ? { pushed: true } : { pushed: false, reason: 'ambiguous-remote' });
    expect(refs('origin1')).toEqual(names.length === 1 ? ['refs/heads/topic'] : []);
  });

  it('publishes a new branch on the remote named', async () => {
    runGit(repo.path, ['branch', 'topic']);
    expect(await svc.publishBranch('topic', last)).toEqual({ pushed: true });
    expect(refs(last)).toEqual(['refs/heads/topic']);
    expect((await svc.branches()).find(b => b.name === 'topic')?.upstream).toBe(`${last}/topic`);
  });

  it('takes checkout.defaultRemote for the default branch', async () => {
    expect(await svc.preferredRemote()).toBeNull();
    runGit(repo.path, ['config', 'checkout.defaultRemote', last]);
    runGit(repo.path, ['branch', '-m', 'trunk']);
    runGit(repo.path, ['branch', 'develop']);
    await svc.push(last, 'trunk');
    runGit(repo.path, ['remote', 'set-head', last, 'trunk']);
    expect(await svc.preferredRemote()).toBe(last);
    expect(await svc.defaultBranch()).toBe('trunk');
  });

  it('pushes and deletes tags and branches on the remote named', async () => {
    runGit(repo.path, ['tag', 'v1']);
    runGit(repo.path, ['branch', 'topic']);
    await svc.pushTag('v1', last);
    await svc.push(last, 'topic');
    expect(refs(last)).toEqual(['refs/heads/topic', 'refs/tags/v1']);
    await svc.deleteRemoteTag('v1', last);
    await svc.deleteRemoteBranch('topic', last);
    expect(refs(last)).toEqual([]);
  });

  it('pushes a tag to every remote', async () => {
    runGit(repo.path, ['tag', 'v1']);
    await svc.pushTagToAllRemotes('v1');
    for (const name of names) expect(refs(name)).toEqual(['refs/tags/v1']);
  });

  it("knows the default branch from the first remote's HEAD", async () => {
    runGit(repo.path, ['branch', '-m', 'trunk']);
    runGit(repo.path, ['branch', 'develop']);
    await svc.push('origin1', 'trunk');
    runGit(repo.path, ['remote', 'set-head', 'origin1', 'trunk']);
    expect(await svc.defaultBranch()).toBe('trunk');
  });

  it.skipIf(!hasFlowNext)('sets up Git Flow on the remote picked, and starts and finishes a feature', async () => {
    await svc.push(last, 'main');
    await svc.flowInit({ ...FLOW, remote: last });
    await svc.flowStart('feature', 'x');
    commit(repo.path, 'work', { 'b.txt': '1\n' });
    await svc.flowFinish('feature', 'x');
    expect(runGit(repo.path, ['log', '--no-merges', '--format=%s', 'develop'])).toContain('work');
  });

  it.skipIf(!hasFlowNext)('starts and finishes in a repository git-flow was set up in without naming a remote', async () => {
    runGit(repo.path, ['push', '-q', last, 'main']);
    runGit(repo.path, ['flow', 'init', '-d']);
    await svc.flowStart('feature', 'x');
    commit(repo.path, 'work', { 'b.txt': '1\n' });
    await svc.flowFinish('feature', 'x');
    expect(runGit(repo.path, ['log', '--no-merges', '--format=%s', 'develop'])).toContain('work');
  });
});
