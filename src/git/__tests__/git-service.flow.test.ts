import { describe, it, expect, beforeEach } from 'vitest';
import { GitService, GitError } from '../git-service';
import type { BranchInfo } from '../types';
import { mockExec, branch } from './git-service.helpers';

describe('GitService git-flow', () => {
  let service: GitService;

  beforeEach(() => {
    service = new GitService('/tmp/test-repo');
  });

  describe('Git Flow availability checks (mock-based)', () => {
    // These cover the failure paths regardless of whether git-flow is
    // installed locally — the integration tests cover the success paths.

    it('isFlowInstalled returns false when `git flow version` rejects', async () => {
      mockExec(service, async () => { throw new GitError('git: flow is not a git command', 1, ['flow', 'version']); });
      expect(await service.isFlowInstalled()).toBe(false);
    });

    it('isFlowInitialized returns false when gitflow.branch.master is unset', async () => {
      mockExec(service, async () => { throw new GitError('', 1, ['config', '--local', '--get', 'gitflow.branch.master']); });
      expect(await service.isFlowInitialized()).toBe(false);
    });

    it('isFlowInitialized returns false when saved flow config points to a missing develop branch', async () => {
      const responses: Record<string, string> = {
        'config --local --get gitflow.branch.master': 'main',
        'config --local --get gitflow.branch.develop': 'develop',
        'config --local --get gitflow.prefix.feature': 'feature/',
        'config --local --get gitflow.prefix.release': 'release/',
        'config --local --get gitflow.prefix.hotfix': 'hotfix/',
        'config --local --get gitflow.prefix.versiontag': 'v',
        'show-ref --verify --quiet refs/heads/main': '',
      };
      mockExec(service, async (args) => {
        const key = args.join(' ');
        if (key in responses) return responses[key];
        throw new GitError('', 1, args);
      });

      expect(await service.isFlowInitialized()).toBe(false);
    });

    it('isFlowInitialized returns true only when config and required branches exist', async () => {
      const responses: Record<string, string> = {
        'config --local --get gitflow.branch.master': 'main',
        'config --local --get gitflow.branch.develop': 'develop',
        'config --local --get gitflow.prefix.feature': 'feature/',
        'config --local --get gitflow.prefix.release': 'release/',
        'config --local --get gitflow.prefix.hotfix': 'hotfix/',
        'config --local --get gitflow.prefix.versiontag': 'v',
        'show-ref --verify --quiet refs/heads/main': '',
        'show-ref --verify --quiet refs/heads/develop': '',
      };
      mockExec(service, async (args) => responses[args.join(' ')] ?? '');

      expect(await service.isFlowInitialized()).toBe(true);
    });

    it('getFlowConfig returns null when any required key is missing', async () => {
      // First config key resolves, second rejects → whole thing nulls out.
      let calls = 0;
      mockExec(service, async () => {
        calls++;
        if (calls === 1) return 'main\n';
        throw new GitError('', 1, ['config', '--local', '--get', 'gitflow.branch.develop']);
      });
      expect(await service.getFlowConfig()).toBeNull();
    });
  });

  describe('flowInit develop branch bootstrap', () => {
    const flowOpts = {
      productionBranch: 'main',
      developBranch: 'develop',
      featurePrefix: 'feature/',
      releasePrefix: 'release/',
      hotfixPrefix: 'hotfix/',
      versionTagPrefix: 'v',
    };
    const flowConfigResponses: Record<string, string> = {
      'config --local --get gitflow.branch.master': 'main',
      'config --local --get gitflow.branch.develop': 'develop',
      'config --local --get gitflow.prefix.feature': 'feature/',
      'config --local --get gitflow.prefix.release': 'release/',
      'config --local --get gitflow.prefix.hotfix': 'hotfix/',
      'config --local --get gitflow.prefix.versiontag': 'v',
    };
    beforeEach(() => {
      (service as unknown as { branches: () => Promise<BranchInfo[]> }).branches = async () => [
        branch('main', { upstream: 'origin/main' }),
        branch('develop', { upstream: 'origin/develop' }),
      ];
    });

    it('creates develop branch from production when develop is missing', async () => {
      const calls: string[][] = [];
      let developCreated = false;
      mockExec(service, async (args) => {
        calls.push(args);
        const key = args.join(' ');
        if (key in flowConfigResponses) return flowConfigResponses[key];
        if (key === 'show-ref --verify --quiet refs/heads/main') return '';
        if (key === 'show-ref --verify --quiet refs/heads/develop') {
          if (developCreated) return '';
          throw new GitError("unknown revision 'develop'", 1, args);
        }
        if (args[0] === 'branch') {
          developCreated = true;
          return '';
        }
        return '';
      });

      await service.flowInit(flowOpts);

      expect(calls).toContainEqual(['flow', 'init', '-f', '-d']);
      const branchCreate = calls.find(c => c[0] === 'branch');
      expect(branchCreate).toEqual(['branch', 'develop', 'main']);
    });

    it('clears stale flow branch config before forced git-flow init', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => {
        calls.push(args);
        const key = args.join(' ');
        if (key in flowConfigResponses) return flowConfigResponses[key];
        if (key === 'show-ref --verify --quiet refs/heads/main') return '';
        if (key === 'show-ref --verify --quiet refs/heads/develop') return '';
        return '';
      });

      await service.flowInit(flowOpts);

      const unsetMaster = calls.findIndex(c => c.join(' ') === 'config --local --unset-all gitflow.branch.master');
      const unsetDevelop = calls.findIndex(c => c.join(' ') === 'config --local --unset-all gitflow.branch.develop');
      const setMaster = calls.findIndex(c => c.join(' ') === 'config --local --replace-all gitflow.branch.master main');
      const setDevelop = calls.findIndex(c => c.join(' ') === 'config --local --replace-all gitflow.branch.develop develop');
      const init = calls.findIndex(c => c.join(' ') === 'flow init -f -d');
      expect(unsetMaster).toBeGreaterThanOrEqual(0);
      expect(unsetDevelop).toBeGreaterThanOrEqual(0);
      expect(setMaster).toBeGreaterThanOrEqual(0);
      expect(setDevelop).toBeGreaterThanOrEqual(0);
      expect(init).toBeGreaterThan(unsetMaster);
      expect(init).toBeGreaterThan(unsetDevelop);
      expect(init).toBeGreaterThan(setMaster);
      expect(init).toBeGreaterThan(setDevelop);
    });

    it('skips develop creation when develop already exists', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => {
        calls.push(args);
        const key = args.join(' ');
        if (key in flowConfigResponses) return flowConfigResponses[key];
        if (key === 'show-ref --verify --quiet refs/heads/main') return '';
        if (key === 'show-ref --verify --quiet refs/heads/develop') return '';
        return '';
      });

      await service.flowInit(flowOpts);

      const branchCreate = calls.find(c => c[0] === 'branch');
      expect(branchCreate).toBeUndefined();
    });

    it('throws a helpful error when production branch is missing', async () => {
      mockExec(service, async (args) => {
        if (args.join(' ') === 'show-ref --verify --quiet refs/heads/main') {
          throw new GitError('not found', 1, args);
        }
        return '';
      });

      await expect(service.flowInit(flowOpts))
        .rejects.toThrow("Branch 'main' does not exist");
    });

    it('pulls with rebase before init when production branch is behind upstream', async () => {
      (service as unknown as { branches: () => Promise<BranchInfo[]> }).branches = async () => [
        branch('main', { current: true, upstream: 'origin/main', behind: 1 }),
      ];
      const calls: string[][] = [];
      mockExec(service, async (args) => {
        calls.push(args);
        if (args.join(' ') === 'show-ref --verify --quiet refs/heads/main') return '';
        const key = args.join(' ');
        if (key in flowConfigResponses) return flowConfigResponses[key];
        if (key === 'show-ref --verify --quiet refs/heads/develop') return '';
        return '';
      });

      await service.flowInit(flowOpts);

      expect(calls).toContainEqual(['pull', '--rebase']);
      expect(calls).toContainEqual(['flow', 'init', '-f', '-d']);
    });

    it('rejects using the same production and develop branch', async () => {
      await expect(service.flowInit({ ...flowOpts, developBranch: 'main' }))
        .rejects.toThrow('production and develop branches must be different');
    });
  });
});

describe('GitService.git-flow shortcuts', () => {
  let service: GitService;
  beforeEach(() => {
    service = new GitService('/tmp/repo');
    (service as unknown as { branches: () => Promise<BranchInfo[]> }).branches = async () => [
      branch('main', { upstream: 'origin/main' }),
      branch('develop', { upstream: 'origin/develop' }),
      branch('feature/login', { upstream: 'origin/feature/login' }),
      branch('release/1.0', { upstream: 'origin/release/1.0' }),
      branch('hotfix/1.0.1', { upstream: 'origin/hotfix/1.0.1' }),
    ];
  });

  const flowConfigResponses: Record<string, string> = {
    'config --local --get gitflow.branch.master': 'main',
    'config --local --get gitflow.branch.develop': 'develop',
    'config --local --get gitflow.prefix.feature': 'feature/',
    'config --local --get gitflow.prefix.release': 'release/',
    'config --local --get gitflow.prefix.hotfix': 'hotfix/',
    'config --local --get gitflow.prefix.versiontag': 'v',
  };

  it('flowStart feature runs git flow feature start <name>', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      const key = args.join(' ');
      if (key in flowConfigResponses) return flowConfigResponses[key];
      if (key === 'show-ref --verify --quiet refs/heads/feature/login') return '';
      return 'ok';
    });
    await service.flowStart('feature', 'login');
    expect(calls).toContainEqual(['flow', 'feature', 'start', 'login']);
  });

  it('flowFinish feature runs git flow feature finish <name>', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      const key = args.join(' ');
      if (key in flowConfigResponses) return flowConfigResponses[key];
      return '';
    });
    await service.flowFinish('feature', 'login');
    expect(calls).toContainEqual(['flow', 'feature', 'finish', 'login']);
  });

  it('flowStart release and flowFinish release include -m message for finish', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      const key = args.join(' ');
      if (key in flowConfigResponses) return flowConfigResponses[key];
      return '';
    });
    await service.flowStart('release', '1.0');
    await service.flowFinish('release', '1.0');
    expect(calls).toContainEqual(['flow', 'release', 'start', '1.0']);
    expect(calls).toContainEqual(['flow', 'release', 'finish', '-m', '1.0', '1.0']);
  });

  it('flowStart hotfix and flowFinish hotfix behave the same way', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      const key = args.join(' ');
      if (key in flowConfigResponses) return flowConfigResponses[key];
      return '';
    });
    await service.flowStart('hotfix', '1.0.1');
    await service.flowFinish('hotfix', '1.0.1');
    expect(calls).toContainEqual(['flow', 'hotfix', 'start', '1.0.1']);
    expect(calls).toContainEqual(['flow', 'hotfix', 'finish', '-m', '1.0.1', '1.0.1']);
  });

  it('flowStart feature rejects when git-flow reports success but the branch is missing', async () => {
    mockExec(service, async (args) => {
      const key = args.join(' ');
      if (key in flowConfigResponses) return flowConfigResponses[key];
      if (key === 'flow feature start login') return 'ok';
      if (key === 'show-ref --verify --quiet refs/heads/feature/login') {
        throw new GitError('', 1, args);
      }
      return '';
    });

    await expect(service.flowStart('feature', 'login'))
      .rejects.toThrow("branch 'feature/login' was not created");
  });

  it('flowStart hotfix pulls with rebase when the production branch is behind upstream', async () => {
    (service as unknown as { branches: () => Promise<BranchInfo[]> }).branches = async () => [
      branch('main', { upstream: 'origin/main', behind: 2 }),
      branch('develop', { current: true, upstream: 'origin/develop' }),
    ];
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      const key = args.join(' ');
      if (key in flowConfigResponses) return flowConfigResponses[key];
      if (key === 'show-ref --verify --quiet refs/heads/hotfix/1.0.1') return '';
      return '';
    });

    await service.flowStart('hotfix', '1.0.1');

    expect(calls).toContainEqual(['checkout', 'main']);
    expect(calls).toContainEqual(['pull', '--rebase']);
    expect(calls).toContainEqual(['checkout', 'develop']);
    expect(calls).toContainEqual(['flow', 'hotfix', 'start', '1.0.1']);
  });

  it('flowFinish release pulls with rebase when a related branch is behind upstream', async () => {
    (service as unknown as { branches: () => Promise<BranchInfo[]> }).branches = async () => [
      branch('main', { current: true, upstream: 'origin/main' }),
      branch('develop', { upstream: 'origin/develop', behind: 1 }),
      branch('release/1.0', { upstream: 'origin/release/1.0' }),
    ];
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      const key = args.join(' ');
      if (key in flowConfigResponses) return flowConfigResponses[key];
      return '';
    });

    await service.flowFinish('release', '1.0');

    expect(calls).toContainEqual(['checkout', 'develop']);
    expect(calls).toContainEqual(['pull', '--rebase']);
    expect(calls).toContainEqual(['checkout', 'main']);
    expect(calls).toContainEqual(['flow', 'release', 'finish', '-m', '1.0', '1.0']);
  });

  it('flowStart hotfix stops before git-flow when pull --rebase fails', async () => {
    (service as unknown as { branches: () => Promise<BranchInfo[]> }).branches = async () => [
      branch('main', { current: true, upstream: 'origin/main', behind: 1 }),
    ];
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      const key = args.join(' ');
      if (key in flowConfigResponses) return flowConfigResponses[key];
      if (key === 'pull --rebase') throw new GitError('rebase conflict', 1, args);
      return '';
    });

    await expect(service.flowStart('hotfix', '1.0.1')).rejects.toThrow('rebase conflict');
    expect(calls).not.toContainEqual(['flow', 'hotfix', 'start', '1.0.1']);
  });

  it('rejects flow names that start with "-" (CLI option injection)', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => { calls.push(args); return ''; });
    await expect(service.flowStart('feature', '--upload-pack=evil')).rejects.toThrow();
    await expect(service.flowFinish('feature', '-x')).rejects.toThrow();
    await expect(service.flowStart('release', '-rf')).rejects.toThrow();
    await expect(service.flowFinish('release', '--force')).rejects.toThrow();
    await expect(service.flowStart('hotfix', '-d')).rejects.toThrow();
    await expect(service.flowFinish('hotfix', '--help')).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it('rejects empty / non-string flow names', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => { calls.push(args); return ''; });
    await expect(service.flowStart('feature', '')).rejects.toThrow();
    // @ts-expect-error - exercising runtime guard
    await expect(service.flowStart('release', undefined)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe('GitService.getFlowBranches', () => {
  let service: GitService;
  beforeEach(() => { service = new GitService('/tmp/repo'); });

  it('returns empty groups when flow config is not set', async () => {
    mockExec(service, async () => { throw new GitError('not set', 1, []); });
    const result = await service.getFlowBranches();
    expect(result).toEqual({ features: [], releases: [], hotfixes: [] });
  });

  it('groups branches by configured prefixes', async () => {
    const responses: Record<string, string> = {
      'config --local --get gitflow.branch.master': 'main',
      'config --local --get gitflow.branch.develop': 'develop',
      'config --local --get gitflow.prefix.feature': 'feature/',
      'config --local --get gitflow.prefix.release': 'release/',
      'config --local --get gitflow.prefix.hotfix': 'hotfix/',
      'config --local --get gitflow.prefix.versiontag': 'v',
      'branch --list': [
        '* develop',
        '  feature/login',
        '  feature/signup',
        '  release/1.0',
        '  hotfix/1.0.1',
        '  main',
      ].join('\n'),
    };
    mockExec(service, async (args) => {
      const key = args.join(' ');
      if (key in responses) return responses[key];
      return '';
    });
    const result = await service.getFlowBranches();
    expect(result.features).toEqual(['feature/login', 'feature/signup']);
    expect(result.releases).toEqual(['release/1.0']);
    expect(result.hotfixes).toEqual(['hotfix/1.0.1']);
  });
});
