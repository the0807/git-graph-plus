import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import { commit, createTempRepo, runGit, type TempRepo } from './helpers';

/** The older git-flow editions answer to the same command. */
const hasFlowNext = (() => {
  try {
    return runGit(process.cwd(), ['flow', 'version']).includes('git-flow-next');
  } catch {
    return false;
  }
})();

const FLOW_CONFIG = {
  productionBranch: 'main',
  developBranch: 'develop',
  featurePrefix: 'feature/',
  releasePrefix: 'release/',
  hotfixPrefix: 'hotfix/',
  versionTagPrefix: 'v',
};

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
    await svc.flowInit(FLOW_CONFIG);
    expect(await svc.flowStatus()).toEqual({ cli: 'next', initialized: true, config: FLOW_CONFIG });
  });

  it('flowInit fails clearly when production branch is missing', async () => {
    const empty = createTempRepo();
    try {
      const emptySvc = new GitService(empty.path);
      // No commits yet → `main` doesn't exist.
      await expect(emptySvc.flowInit(FLOW_CONFIG)).rejects.toThrow(/does not exist/);
    } finally {
      empty.cleanup();
    }
  });

  it('flowInit takes the names as given, creating no other branch, and a second init replaces them', async () => {
    runGit(repo.path, ['branch', '-m', 'main', 'prod']);
    const custom = { productionBranch: 'prod', developBranch: 'Dev.1', featurePrefix: 'f/', releasePrefix: 'r/', hotfixPrefix: 'h/', versionTagPrefix: 'v' };
    await svc.flowInit(custom);
    expect((await svc.flowStatus()).config).toEqual(custom);
    expect(localBranches(repo.path)).toEqual(['Dev.1', 'prod']);

    const renamed = { ...custom, developBranch: 'dev2', versionTagPrefix: '' };
    await svc.flowInit(renamed);
    expect((await svc.flowStatus()).config).toEqual(renamed);
  });

  it('flowInit starts develop from the remote one when only the remote has it', async () => {
    const hash = runGit(repo.path, ['commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'remote work']).trim();
    runGit(repo.path, ['update-ref', 'refs/remotes/origin/develop', hash]);
    await svc.flowInit(FLOW_CONFIG);
    expect(runGit(repo.path, ['rev-parse', 'develop']).trim()).toBe(hash);
  });

  it('flowInit refuses to overwrite another git-flow-next workflow', async () => {
    runGit(repo.path, ['flow', 'init', '--preset=github']);
    const before = runGit(repo.path, ['config', '--local', '--list']);
    await expect(svc.flowInit(FLOW_CONFIG)).rejects.toThrow(/other than classic Git Flow/);
    expect(runGit(repo.path, ['config', '--local', '--list'])).toBe(before);
  });

  it('works in a repository that git-flow AVH initialized', async () => {
    runGit(repo.path, ['branch', 'develop']);
    for (const [key, value] of [
      ['branch.master', 'main'], ['branch.develop', 'develop'], ['prefix.feature', 'ft/'],
      ['prefix.release', 'release/'], ['prefix.hotfix', 'hotfix/'], ['prefix.versiontag', 'v'],
    ]) runGit(repo.path, ['config', `gitflow.${key}`, value]);
    expect(await svc.flowStatus()).toEqual({ cli: 'next', initialized: true, config: { ...FLOW_CONFIG, featurePrefix: 'ft/' } });

    await svc.flowStart('feature', 'old');
    expect((await svc.getFlowBranches()).features).toEqual(['ft/old']);
    commit(repo.path, 'old work', { 'old.ts': 'x\n' });
    await svc.flowFinish('feature', 'old');
    await svc.flowStart('release', '1.0');
    await svc.flowFinish('release', '1.0');
    expect(localBranches(repo.path)).toEqual(['develop', 'main']);
    expect(runGit(repo.path, ['tag', '-l']).trim()).toBe('v1.0');
  });

  describe('flow lifecycle (after init)', () => {
    beforeEach(async () => {
      await svc.flowInit(FLOW_CONFIG);
    });

    it('flowStart feature adds the prefix; flowFinish feature merges the feature into develop and deletes the branch', async () => {
      await svc.flowStart('feature', 'login');
      expect((await svc.getFlowBranches()).features).toContain('feature/login');
      // Make at least one commit so the merge has content (git-flow tolerates
      // empty merges, but a real commit exercises the merge path properly).
      commit(repo.path, 'feature work', { 'login.ts': 'x\n' });

      await svc.flowFinish('feature', 'login');

      const branches = await svc.getFlowBranches();
      expect(branches.features).not.toContain('feature/login');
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
      expect((await svc.getFlowBranches()).features).toEqual(['feature/clash']);

      writeFileSync(join(repo.path, 'a.txt'), 'both\n');
      runGit(repo.path, ['add', 'a.txt']);
      runGit(repo.path, ['commit', '-q', '--no-edit']);
      await svc.flowFinish('feature', 'clash');
      expect((await svc.getFlowBranches()).features).toEqual([]);
    });

    it('flowStart release + flowFinish release tags the version and merges back', async () => {
      // Need a develop commit so release start has something to base off of.
      runGit(repo.path, ['checkout', 'develop']);
      commit(repo.path, 'pre-release work', { 'feat.ts': 'x\n' });

      await svc.flowStart('release', '1.0.0');
      const branches1 = await svc.getFlowBranches();
      expect(branches1.releases).toContain('release/1.0.0');

      await svc.flowFinish('release', '1.0.0');
      // After finish, release branch should be gone and tag should exist.
      const branchesAfter = await svc.getFlowBranches();
      expect(branchesAfter.releases).not.toContain('release/1.0.0');
      const tags = runGit(repo.path, ['tag', '-l']);
      expect(tags).toContain('v1.0.0');
    });

    it('flowStart hotfix + flowFinish hotfix tags from main and merges back', async () => {
      await svc.flowStart('hotfix', '1.0.1');
      const branches1 = await svc.getFlowBranches();
      expect(branches1.hotfixes).toContain('hotfix/1.0.1');

      // git-flow requires at least one commit on the hotfix branch before finish.
      commit(repo.path, 'hotfix patch', { 'patch.ts': 'p\n' });

      await svc.flowFinish('hotfix', '1.0.1');
      const branchesAfter = await svc.getFlowBranches();
      expect(branchesAfter.hotfixes).not.toContain('hotfix/1.0.1');
      const tags = runGit(repo.path, ['tag', '-l']);
      expect(tags).toContain('v1.0.1');
    });
  });
});
