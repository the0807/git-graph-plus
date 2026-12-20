import { describe, it, expect, beforeEach } from 'vitest';
import { GitService, GitError } from '../git-service';
import type { BranchInfo } from '../types';
import { mockExec, branch } from './git-service.helpers';

/** `git config -z --get-regexp '^gitflow\.'`, as GitFlow reads its config. */
const FLOW_CONFIG_READ = 'config -z --get-regexp ^gitflow\\.';
const flowConfig = (values: Record<string, string>) =>
  Object.entries(values).map(([key, value]) => `${key}\n${value}`).join('\0') + '\0';
const FLOW_CONFIG = flowConfig({
  'gitflow.version': '1.0',
  'gitflow.branch.main.type': 'base',
  'gitflow.branch.develop.type': 'base',
  'gitflow.branch.develop.parent': 'main',
  'gitflow.branch.develop.autoupdate': 'true',
  'gitflow.branch.feature.type': 'topic',
  'gitflow.branch.feature.parent': 'develop',
  'gitflow.branch.feature.prefix': 'feature/',
  'gitflow.branch.release.type': 'topic',
  'gitflow.branch.release.parent': 'main',
  'gitflow.branch.release.startpoint': 'develop',
  'gitflow.branch.release.prefix': 'release/',
  'gitflow.branch.release.tag': 'true',
  'gitflow.branch.release.tagprefix': 'v',
  'gitflow.branch.hotfix.type': 'topic',
  'gitflow.branch.hotfix.parent': 'main',
  'gitflow.branch.hotfix.prefix': 'hotfix/',
  'gitflow.branch.hotfix.tag': 'true',
  'gitflow.branch.support.type': 'topic',
  'gitflow.branch.support.parent': 'main',
  'gitflow.branch.support.prefix': 'support/',
  'gitflow.branch.support.upstreamstrategy': 'none',
});

describe('GitService git-flow', () => {
  let service: GitService;

  beforeEach(() => {
    service = new GitService('/tmp/test-repo');
  });

  describe('Git Flow availability checks (mock-based)', () => {
    // These cover the failure paths regardless of whether git-flow is
    // installed locally — the integration tests cover the success paths.

    it('flowStatus: says a repository is set up even when git-flow-next is missing', async () => {
      mockExec(service, async (args) => {
        if (args[0] === 'flow') throw new GitError('git: flow is not a git command', 1, args);
        if (args.join(' ') === FLOW_CONFIG_READ) return FLOW_CONFIG;
        return '';
      });
      expect(await service.flowStatus()).toMatchObject({ cli: 'missing', initialized: true });
    });

    it('flowStatus checks the install once it was found, but again after a miss', async () => {
      let versionChecks = 0;
      let missing = true;
      mockExec(service, async (args) => {
        if (args[0] === 'flow') {
          versionChecks++;
          if (missing) throw new GitError('git: flow is not a git command', 1, args);
          return '2.1.0 (git-flow-next)';
        }
        return '';
      });
      expect((await service.flowStatus()).cli).toBe('missing');
      missing = false;
      expect((await service.flowStatus()).cli).toBe('next');
      expect((await service.flowStatus()).cli).toBe('next');
      expect(versionChecks).toBe(2);
    });

    it('flowStatus tells an older git-flow from git-flow-next', async () => {
      mockExec(service, async (args) => (args[0] === 'flow' ? '1.12.3 (AVH Edition)' : FLOW_CONFIG));
      expect(await service.flowStatus()).toMatchObject({ cli: 'other' });
    });

    it('flowStatus: not initialized when no gitflow key is set', async () => {
      mockExec(service, async (args) => {
        if (args.join(' ') === FLOW_CONFIG_READ) throw new GitError('', 1, args);
        return args[0] === 'flow' ? '2.1.0 (git-flow-next)' : '';
      });
      expect(await service.flowStatus()).toEqual({ cli: 'next', initialized: false, config: null });
    });

    it('flowStatus: not initialized when the saved config points to a missing develop branch', async () => {
      const responses: Record<string, string> = {
        'flow version': '2.1.0 (git-flow-next)',
        [FLOW_CONFIG_READ]: FLOW_CONFIG,
        'show-ref --verify --quiet refs/heads/main': '',
      };
      mockExec(service, async (args) => {
        const key = args.join(' ');
        if (key in responses) return responses[key];
        throw new GitError('', 1, args);
      });

      expect((await service.flowStatus()).initialized).toBe(false);
    });

    it('flowStatus: initialized, with its config, from one config read', async () => {
      const calls: string[][] = [];
      const responses: Record<string, string> = {
        'flow version': '2.1.0 (git-flow-next)',
        [FLOW_CONFIG_READ]: FLOW_CONFIG,
        'show-ref --verify --quiet refs/heads/main': '',
        'show-ref --verify --quiet refs/heads/develop': '',
      };
      mockExec(service, async (args) => { calls.push(args); return responses[args.join(' ')] ?? ''; });

      expect(await service.flowStatus()).toEqual({
        cli: 'next',
        initialized: true,
        config: {
          bases: [
            { name: 'main', parent: null, autoUpdate: false },
            { name: 'develop', parent: 'main', autoUpdate: true },
          ],
          topics: {
            feature: { prefix: 'feature/', startPoint: 'develop', parent: 'develop', tagPrefix: null, finishes: true },
            release: { prefix: 'release/', startPoint: 'develop', parent: 'main', tagPrefix: 'v', finishes: true },
            hotfix: { prefix: 'hotfix/', startPoint: 'main', parent: 'main', tagPrefix: '', finishes: true },
            support: { prefix: 'support/', startPoint: 'main', parent: 'main', tagPrefix: null, finishes: false },
          },
        },
      });
      expect(calls.filter(c => c[0] === 'config')).toHaveLength(1);
    });

    it('getFlowBranches lists no branches for a type with an empty prefix', async () => {
      mockExec(service, async (args) => (args.join(' ') === FLOW_CONFIG_READ
        ? flowConfig({
          'gitflow.branch.master': 'main', 'gitflow.branch.develop': 'develop',
          'gitflow.prefix.feature': '', 'gitflow.prefix.release': 'release/', 'gitflow.prefix.hotfix': 'hotfix/',
        })
        : ''));
      (service as unknown as { branches: () => Promise<BranchInfo[]> }).branches = async () =>
        ['main', 'develop', 'release/1.0', 'topic'].map(n => branch(n));
      expect(await service.getFlowBranches()).toEqual({ feature: [], release: ['release/1.0'], hotfix: [] });
    });

    it('flowStatus: not initialized when a required key is missing', async () => {
      mockExec(service, async (args) => (args.join(' ') === FLOW_CONFIG_READ
        ? flowConfig({ 'gitflow.branch.master': 'main', 'gitflow.prefix.feature': 'feature/' })
        : '2.1.0 (git-flow-next)'));
      expect(await service.flowStatus()).toEqual({ cli: 'next', initialized: false, config: null });
    });
  });

  describe('flowInit checks', () => {
    const flowOpts = {
      workflow: 'classic' as const,
      branches: { production: 'main', develop: 'develop' },
      prefixes: { feature: 'feature/', bugfix: 'bugfix/', release: 'release/', hotfix: 'hotfix/', support: 'support/' },
      versionTagPrefix: 'v',
    };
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

    it('refuses names it cannot use before touching the repository', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      const init = (options: object) => service.flowInit({ ...flowOpts, ...options });
      await expect(init({ branches: { production: 'main', develop: 'main' } })).rejects.toThrow('must be different');
      await expect(init({ branches: { production: 'main' } })).rejects.toThrow();
      await expect(init({ branches: { production: 'main', develop: '--force' } })).rejects.toThrow();
      await expect(init({ workflow: 'toString' })).rejects.toThrow('Unknown workflow');
      expect(calls).toEqual([]);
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
    [FLOW_CONFIG_READ]: FLOW_CONFIG,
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
    expect(calls).toContainEqual(['flow', 'feature', 'finish', '--no-fetch', '--no-ff', 'login']);
  });

  it("flowFinish leaves fetching and merging to the repository's own settings", async () => {
    const finishWith = async (extra: Record<string, string>) => {
      let finish: string[] = [];
      mockExec(service, async (args) => {
        if (args[0] === 'flow') finish = args;
        return args.join(' ') === FLOW_CONFIG_READ ? FLOW_CONFIG + flowConfig(extra) : '';
      });
      await service.flowFinish('feature', 'x');
      return finish.slice(3, -1);
    };
    expect(await finishWith({ 'gitflow.feature.finish.fetch': 'true' })).toEqual(['--no-ff']);
    expect(await finishWith({ 'gitflow.feature.finish.squash': 'true' })).toEqual(['--no-fetch']);
    expect(await finishWith({ 'gitflow.branch.feature.upstreamstrategy': 'rebase' })).toEqual(['--no-fetch']);
    // Another type's setting doesn't count.
    expect(await finishWith({ 'gitflow.release.finish.ff': 'true' })).toEqual(['--no-fetch', '--no-ff']);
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
    expect(calls).toContainEqual(['flow', 'release', 'finish', '--no-fetch', '--no-ff', '-m', '1.0', '1.0']);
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
    expect(calls).toContainEqual(['flow', 'hotfix', 'finish', '--no-fetch', '--no-ff', '-m', '1.0.1', '1.0.1']);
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

  it('runs git-flow without pulling or switching branches, like the CLI, even when behind upstream', async () => {
    (service as unknown as { branches: () => Promise<BranchInfo[]> }).branches = async () => [
      branch('main', { upstream: 'origin/main', behind: 2 }),
      branch('develop', { current: true, upstream: 'origin/develop', behind: 1 }),
    ];
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      const key = args.join(' ');
      if (key in flowConfigResponses) return flowConfigResponses[key];
      return '';
    });

    await service.flowStart('hotfix', '1.0.1');
    await service.flowFinish('release', '1.0');

    expect(calls.filter(a => a[0] === 'pull' || a[0] === 'checkout')).toEqual([]);
    expect(calls).toContainEqual(['flow', 'hotfix', 'start', '1.0.1']);
    expect(calls).toContainEqual(['flow', 'release', 'finish', '--no-fetch', '--no-ff', '-m', '1.0', '1.0']);
  });

  it('refuses a branch type the workflow does not have', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      return args.join(' ') === FLOW_CONFIG_READ
        ? flowConfig({
          'gitflow.version': '1.0', 'gitflow.branch.main.type': 'base',
          'gitflow.branch.feature.type': 'topic', 'gitflow.branch.feature.parent': 'main', 'gitflow.branch.feature.prefix': 'feature/',
        })
        : '';
    });
    await expect(service.flowStart('release', '1.0')).rejects.toThrow('has no release branches');
    await expect(service.flowFinish('hotfix', '1.0')).rejects.toThrow('has no hotfix branches');
    await expect(service.flowStart('toString', 'x')).rejects.toThrow('has no toString branches');
    expect(calls.filter(c => c[0] === 'flow')).toEqual([]);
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

  it('returns no groups when flow config is not set', async () => {
    mockExec(service, async () => { throw new GitError('not set', 1, []); });
    const result = await service.getFlowBranches();
    expect(result).toEqual({});
  });

  it('groups local branches by configured prefixes, leaving out remote-tracking ones', async () => {
    // `for-each-ref --format=%(HEAD)%(refname)%00%(objectname:short)%00%(upstream)%00%(upstream:track,nobracket)`.
    // A remote named `feature` makes `feature/remote` look like a feature
    // branch by name: only its being remote-tracking keeps it out.
    const refs = ['develop', 'feature/login', 'feature/signup', 'release/1.0', 'hotfix/1.0.1', 'main']
      .map(b => `${b === 'develop' ? '*' : ' '}refs/heads/${b}\0abc1234\0\0`)
      .concat(' refs/remotes/feature/remote\0abc1234\0\0', ' refs/remotes/origin/feature/login\0abc1234\0\0');
    mockExec(service, async (args) => {
      if (args.join(' ') === FLOW_CONFIG_READ) return FLOW_CONFIG;
      if (args[0] === 'for-each-ref') return refs.join('\n');
      if (args[0] === 'remote') return 'feature\norigin\n';
      return '';
    });
    const result = await service.getFlowBranches();
    expect(result.feature).toEqual(['feature/login', 'feature/signup']);
    expect(result.release).toEqual(['release/1.0']);
    expect(result.hotfix).toEqual(['hotfix/1.0.1']);
  });
});
