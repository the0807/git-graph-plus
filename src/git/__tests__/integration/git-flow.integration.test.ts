import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { flowWorkflowOf } from '../../flow-workflows';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import { CLASSIC, classicConfig, localBranches, sorted } from './git-flow.helpers';
import { commit, createTempRepo, hasFlowNext, runGit, type TempRepo } from './helpers';

describe.skipIf(!hasFlowNext())('GitService integration — Git Flow', () => {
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
