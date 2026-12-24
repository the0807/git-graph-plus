import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { flowWorkflowOf } from '../../flow-workflows';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import type { FlowConfig, FlowInitOptions } from '../../types';
import { commit, createTempRepo, runGit, type TempRepo } from './helpers';

/** The older git-flow editions answer to the same command. */
const hasFlowNext = (() => {
  try {
    return runGit(process.cwd(), ['flow', 'version']).includes('git-flow-next');
  } catch {
    return false;
  }
})();

const CLASSIC: FlowInitOptions = {
  workflow: 'classic',
  branches: { production: 'main', develop: 'develop' },
  prefixes: { feature: 'feature/', bugfix: 'bugfix/', release: 'release/', hotfix: 'hotfix/', support: 'support/' },
  versionTagPrefix: 'v',
};

/** What flowStatus reports for a classic setup with these names. */
const classicConfig = (production: string, develop: string, [feature, release, hotfix, bugfix = 'bugfix/', support = 'support/']: string[], tagPrefix: string): FlowConfig => ({
  bases: [
    { name: production, parent: null, autoUpdate: false },
    { name: develop, parent: production, autoUpdate: true },
  ],
  topics: {
    feature: { prefix: feature, startPoint: develop, parent: develop, tagPrefix: null, finishes: true },
    release: { prefix: release, startPoint: develop, parent: production, tagPrefix, finishes: true },
    hotfix: { prefix: hotfix, startPoint: production, parent: production, tagPrefix, finishes: true },
    bugfix: { prefix: bugfix, startPoint: develop, parent: develop, tagPrefix: null, finishes: true },
    support: { prefix: support, startPoint: production, parent: production, tagPrefix: null, finishes: false },
  },
});

/** Branches in a fixed order: git config lists them as they were written. */
const sorted = (config: FlowConfig | null) =>
  config && { ...config, bases: [...config.bases].sort((a, b) => a.name.localeCompare(b.name)) };

const localBranches = (path: string) =>
  runGit(path, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']).trim().split('\n').sort();

describe.skipIf(!hasFlowNext)('GitService integration — Git Flow', () => {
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

  it('GitHub Flow: a feature goes from main back into main', async () => {
    await svc.flowInit({ workflow: 'github', branches: { main: 'main' }, prefixes: { feature: 'feature/' }, versionTagPrefix: '' });
    expect(flowWorkflowOf((await svc.flowStatus()).config!)).toBe('github');
    expect(localBranches(repo.path)).toEqual(['main']);
    await svc.flowStart('feature', 'x');
    commit(repo.path, 'feature work', { 'x.ts': 'x\n' });
    await svc.flowFinish('feature', 'x');
    expect(localBranches(repo.path)).toEqual(['main']);
    expect(runGit(repo.path, ['log', '--format=%s', 'main'])).toContain('feature work');
  });

  it('GitLab Flow: a feature goes into main and a hotfix into production, even when their names are swapped', async () => {
    // `main` as the production name and `production` as the main one: each is
    // the other's name in the preset.
    runGit(repo.path, ['branch', 'production']);
    await svc.flowInit({
      workflow: 'gitlab', branches: { production: 'main', staging: 'pre', main: 'production' },
      prefixes: { feature: 'feature/', hotfix: 'fix/' }, versionTagPrefix: '',
    });
    expect(localBranches(repo.path)).toEqual(['main', 'pre', 'production']);
    expect(flowWorkflowOf((await svc.flowStatus()).config!)).toBe('gitlab');
    expect(sorted((await svc.flowStatus()).config)).toEqual({
      bases: [
        { name: 'main', parent: null, autoUpdate: false },
        { name: 'pre', parent: 'main', autoUpdate: false },
        { name: 'production', parent: 'pre', autoUpdate: false },
      ],
      topics: {
        feature: { prefix: 'feature/', startPoint: 'production', parent: 'production', tagPrefix: null, finishes: true },
        hotfix: { prefix: 'fix/', startPoint: 'main', parent: 'main', tagPrefix: null, finishes: true },
      },
    });

    await svc.flowStart('feature', 'x');
    commit(repo.path, 'feature work', { 'x.ts': 'x\n' });
    await svc.flowFinish('feature', 'x');
    await svc.flowStart('hotfix', 'y');
    commit(repo.path, 'hotfix work', { 'y.ts': 'y\n' });
    await svc.flowFinish('hotfix', 'y');
    const merged = (branch: string) => runGit(repo.path, ['log', '--no-merges', '--format=%s', branch]).trim().split('\n').sort();
    expect(merged('production')).toEqual(['feature work', 'init']);
    expect(merged('main')).toEqual(['hotfix work', 'init']);
    expect(runGit(repo.path, ['tag', '-l'])).toBe('');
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

  it('starts and finishes a bugfix and a type the repository defines itself', async () => {
    await svc.flowInit(CLASSIC);
    runGit(repo.path, ['flow', 'config', 'add', 'topic', 'My.Task', 'develop', '--prefix=task/', '--tag=true']);
    for (const [type, branch] of [['bugfix', 'bugfix/x'], ['My.Task', 'task/x']]) {
      await svc.flowStart(type, 'x');
      expect((await svc.getFlowBranches())[type], type).toEqual([branch]);
      commit(repo.path, `${type} work`, { [`${type}.ts`]: 'x\n' });
      await svc.flowFinish(type, 'x');
      expect((await svc.getFlowBranches())[type], type).toEqual([]);
      expect(runGit(repo.path, ['log', '--format=%s', 'develop'])).toContain(`${type} work`);
    }
    expect(runGit(repo.path, ['tag', '-l']).trim()).toBe('x');
  });

  it('starts a support branch from production, and refuses to finish it: that would merge and delete it', async () => {
    await svc.flowInit(CLASSIC);
    await svc.flowStart('support', '1.x');
    commit(repo.path, 'old version fix', { 'old.ts': 'x\n' });
    await expect(svc.flowFinish('support', '1.x')).rejects.toThrow(/meant to stay/);
    expect(localBranches(repo.path)).toEqual(['develop', 'main', 'support/1.x']);
    expect(runGit(repo.path, ['log', '--format=%s', 'main'])).not.toContain('old version fix');
  });

  it('flowInit refuses to overwrite a setup it cannot read', async () => {
    runGit(repo.path, ['config', 'gitflow.version', '9.0']);
    const before = runGit(repo.path, ['config', '--local', '--list']);
    await expect(svc.flowInit(CLASSIC)).rejects.toThrow(/cannot read/);
    expect(runGit(repo.path, ['config', '--local', '--list'])).toBe(before);
  });

  it('works in a repository that git-flow AVH initialized', async () => {
    runGit(repo.path, ['branch', 'develop']);
    for (const [key, value] of [
      ['branch.master', 'main'], ['branch.develop', 'develop'], ['prefix.feature', 'ft/'],
      ['prefix.release', 'release/'], ['prefix.hotfix', 'hotfix/'], ['prefix.versiontag', 'v'],
      ['prefix.bugfix', 'bugfix/'], ['prefix.support', 'support/'],
    ]) runGit(repo.path, ['config', `gitflow.${key}`, value]);
    expect(await svc.flowStatus()).toEqual({
      cli: 'next', initialized: true, config: classicConfig('main', 'develop', ['ft/', 'release/', 'hotfix/'], 'v'),
    });

    await svc.flowStart('feature', 'old');
    expect((await svc.getFlowBranches()).feature).toEqual(['ft/old']);
    commit(repo.path, 'old work', { 'old.ts': 'x\n' });
    await svc.flowFinish('feature', 'old');
    await svc.flowStart('release', '1.0');
    await svc.flowFinish('release', '1.0');
    expect(localBranches(repo.path)).toEqual(['develop', 'main']);
    expect(runGit(repo.path, ['tag', '-l']).trim()).toBe('v1.0');
  });

  describe('flow lifecycle (after init)', () => {
    beforeEach(async () => {
      await svc.flowInit(CLASSIC);
    });

    it('flowStart feature adds the prefix; flowFinish feature merges the feature into develop and deletes the branch', async () => {
      await svc.flowStart('feature', 'login');
      expect((await svc.getFlowBranches()).feature).toContain('feature/login');
      // Make at least one commit so the merge has content (git-flow tolerates
      // empty merges, but a real commit exercises the merge path properly).
      commit(repo.path, 'feature work', { 'login.ts': 'x\n' });

      await svc.flowFinish('feature', 'login');

      const branches = await svc.getFlowBranches();
      expect(branches.feature).not.toContain('feature/login');
      // Develop should now contain the feature work.
      runGit(repo.path, ['checkout', 'develop']);
      const log = runGit(repo.path, ['log', '--format=%s', '-n', '5']);
      expect(log).toContain('feature work');
      // Merged with a merge commit, so the graph shows the branch.
      expect(log).toContain("Merge branch 'feature/login'");
    });

    it('flowFinish fails on a conflict, and finishes once the merge is committed', async () => {
      await svc.flowStart('feature', 'clash');
      commit(repo.path, 'ours', { 'a.txt': 'feature\n' });
      runGit(repo.path, ['checkout', '-q', 'develop']);
      commit(repo.path, 'theirs', { 'a.txt': 'develop\n' });

      await expect(svc.flowFinish('feature', 'clash')).rejects.toThrow();
      expect((await svc.getOperationState()).type).toBe('merge');
      expect((await svc.getFlowBranches()).feature).toEqual(['feature/clash']);

      writeFileSync(join(repo.path, 'a.txt'), 'both\n');
      runGit(repo.path, ['add', 'a.txt']);
      runGit(repo.path, ['commit', '-q', '--no-edit']);
      await svc.flowFinish('feature', 'clash');
      expect((await svc.getFlowBranches()).feature).toEqual([]);
    });

    it('flowStart release + flowFinish release tags the version and merges back', async () => {
      // Need a develop commit so release start has something to base off of.
      runGit(repo.path, ['checkout', 'develop']);
      commit(repo.path, 'pre-release work', { 'feat.ts': 'x\n' });

      await svc.flowStart('release', '1.0.0');
      const branches1 = await svc.getFlowBranches();
      expect(branches1.release).toContain('release/1.0.0');

      await svc.flowFinish('release', '1.0.0');
      // After finish, release branch should be gone and tag should exist.
      const branchesAfter = await svc.getFlowBranches();
      expect(branchesAfter.release).not.toContain('release/1.0.0');
      const tags = runGit(repo.path, ['tag', '-l']);
      expect(tags).toContain('v1.0.0');
    });

    it('flowStart hotfix + flowFinish hotfix tags from main and merges back', async () => {
      await svc.flowStart('hotfix', '1.0.1');
      const branches1 = await svc.getFlowBranches();
      expect(branches1.hotfix).toContain('hotfix/1.0.1');

      // git-flow requires at least one commit on the hotfix branch before finish.
      commit(repo.path, 'hotfix patch', { 'patch.ts': 'p\n' });

      await svc.flowFinish('hotfix', '1.0.1');
      const branchesAfter = await svc.getFlowBranches();
      expect(branchesAfter.hotfix).not.toContain('hotfix/1.0.1');
      const tags = runGit(repo.path, ['tag', '-l']);
      expect(tags).toContain('v1.0.1');
    });
  });
});
