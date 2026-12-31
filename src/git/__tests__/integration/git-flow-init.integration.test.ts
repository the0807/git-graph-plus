import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { flowWorkflowOf } from '../../flow-workflows';
import { GitService } from '../../git-service';
import type { FlowInitOptions } from '../../types';
import { CLASSIC, classicConfig, localBranches, sorted } from './git-flow.helpers';
import { commit, createTempRepo, hasFlowNext, runGit, type TempRepo } from './helpers';

describe.skipIf(!hasFlowNext())('GitService integration — Git Flow init', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    // Need at least one commit on `main` (the production branch) so
    // `flow init` has something to base develop on.
    commit(repo.path, 'init', { 'README.md': 'r\n' });
  });
  afterEach(() => repo.cleanup());

  it('flowInit sets the branches and prefixes flowStatus then reports', async () => {
    expect(await svc.flowStatus()).toEqual({ cli: 'next', initialized: false, config: null });
    await svc.flowInit(CLASSIC);
    const status = await svc.flowStatus();
    expect(status).toMatchObject({ cli: 'next', initialized: true });
    expect(flowWorkflowOf(status.config!)).toBe('classic');
    expect(sorted(status.config)).toEqual(sorted(classicConfig('main', 'develop', ['feature/', 'release/', 'hotfix/'], 'v')));
  });

  it('flowInit fails clearly when production branch is missing', async () => {
    const empty = createTempRepo();
    try {
      const emptySvc = new GitService(empty.path);
      // No commits yet → `main` doesn't exist.
      await expect(emptySvc.flowInit(CLASSIC)).rejects.toThrow(/does not exist/);
    } finally {
      empty.cleanup();
    }
  });

  it('flowInit takes the names as given, creating no other branch, and a second init replaces the setup', async () => {
    runGit(repo.path, ['branch', '-m', 'main', 'prod']);
    const custom: FlowInitOptions = {
      workflow: 'classic', branches: { production: 'prod', develop: 'Dev.1' },
      prefixes: { feature: 'f/', bugfix: 'b/', release: 'r/', hotfix: 'h/', support: 's/' }, versionTagPrefix: 'v',
    };
    await svc.flowInit(custom);
    expect(sorted((await svc.flowStatus()).config)).toEqual(sorted(classicConfig('prod', 'Dev.1', ['f/', 'r/', 'h/', 'b/', 's/'], 'v')));
    expect(localBranches(repo.path)).toEqual(['Dev.1', 'prod']);

    await svc.flowInit({ ...custom, branches: { production: 'prod', develop: 'dev2' }, versionTagPrefix: '' });
    expect(sorted((await svc.flowStatus()).config)).toEqual(sorted(classicConfig('prod', 'dev2', ['f/', 'r/', 'h/', 'b/', 's/'], '')));

    await svc.flowInit({ workflow: 'github', branches: { main: 'prod' }, prefixes: { feature: 'feat/' }, versionTagPrefix: '' });
    expect((await svc.flowStatus()).config).toEqual({
      bases: [{ name: 'prod', parent: null, autoUpdate: false }],
      topics: { feature: { prefix: 'feat/', startPoint: 'prod', parent: 'prod', tagPrefix: null, finishes: true } },
    });
  });

  it('flowInit starts develop from the remote one when only the remote has it', async () => {
    const hash = runGit(repo.path, ['commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'remote work']).trim();
    runGit(repo.path, ['update-ref', 'refs/remotes/origin/develop', hash]);
    await svc.flowInit(CLASSIC);
    expect(runGit(repo.path, ['rev-parse', 'develop']).trim()).toBe(hash);
  });

  it('flowInit takes the remote that stands in for a missing origin, and tells git-flow', async () => {
    const hash = runGit(repo.path, ['commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'remote work']).trim();
    runGit(repo.path, ['remote', 'add', 'company', '/nowhere']);
    runGit(repo.path, ['update-ref', 'refs/remotes/company/develop', hash]);
    await svc.flowInit(CLASSIC);
    expect(runGit(repo.path, ['rev-parse', 'develop']).trim()).toBe(hash);
    expect(runGit(repo.path, ['config', 'gitflow.origin']).trim()).toBe('company');
  });

  it('flowInit uses the remote the user picked, and tells git-flow', async () => {
    const hash = runGit(repo.path, ['commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'remote work']).trim();
    runGit(repo.path, ['remote', 'add', 'origin', '/nowhere']);
    runGit(repo.path, ['remote', 'add', 'upstream', '/nowhere']);
    runGit(repo.path, ['update-ref', 'refs/remotes/upstream/develop', hash]);
    await svc.flowInit({ ...CLASSIC, remote: 'upstream' });
    expect(runGit(repo.path, ['rev-parse', 'develop']).trim()).toBe(hash);
    expect((await svc.flowStatus()).remote).toBe('upstream');
    // Back to git-flow's default, which the setting would otherwise hide.
    await svc.flowInit({ ...CLASSIC, remote: 'origin' });
    expect((await svc.flowStatus()).remote).toBe('origin');
  });

  it('flowInit refuses a remote the repository does not have', async () => {
    await expect(svc.flowInit({ ...CLASSIC, remote: 'gone' })).rejects.toThrow("Remote 'gone' does not exist");
    expect(localBranches(repo.path)).toEqual(['main']);
  });

  it("flowInit keeps the remote git-flow is already set to use", async () => {
    runGit(repo.path, ['remote', 'add', 'company', '/nowhere']);
    runGit(repo.path, ['remote', 'add', 'fork', '/nowhere']);
    runGit(repo.path, ['config', 'gitflow.origin', 'fork']);
    await svc.flowInit(CLASSIC);
    expect(runGit(repo.path, ['config', 'gitflow.origin']).trim()).toBe('fork');
  });

  it("flowInit leaves git-flow's default remote alone when there is an origin", async () => {
    runGit(repo.path, ['remote', 'add', 'company', '/nowhere']);
    runGit(repo.path, ['remote', 'add', 'origin', '/nowhere']);
    await svc.flowInit(CLASSIC);
    expect(runGit(repo.path, ['config', '--get-regexp', '^gitflow\\.'])).not.toMatch(/^gitflow\.origin/m);
  });

  it('flowInit refuses to overwrite a setup it cannot read', async () => {
    runGit(repo.path, ['config', 'gitflow.version', '9.0']);
    const before = runGit(repo.path, ['config', '--local', '--list']);
    await expect(svc.flowInit(CLASSIC)).rejects.toThrow(/cannot read/);
    expect(runGit(repo.path, ['config', '--local', '--list'])).toBe(before);
  });
});
