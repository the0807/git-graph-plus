import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { posix, win32 } from 'path';
import { homedir } from 'os';
import { currentRepoHost, setRepoHostSource } from '../current-host';
import { GitService } from '../git-service';
import { localRepoHost } from '../local-repo-host';
import type { RepoHost } from '../repo-host';
import { RepoDiscoveryService } from '../../services/repo-discovery';
import { gitFlowInstallPlan } from '../../utils/git-flow-installer';
import { expandHome, homeDir } from '../../utils/home';
import { lastSegment, pathBelow, pathKey, samePath, tildePath } from '../../utils/path';
import { resolveRepoRelativePath } from '../../utils/path-validation';
import { resolveDefaultWorktreePath } from '../../utils/worktree-path';

const realPlatform = process.platform;
const onPlatform = (platform: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: platform });

const server = (change: Partial<RepoHost> = {}): RepoHost => ({
  ...localRepoHost, id: 'ssh:a', ignoresCase: false, home: '/home/dev', path: posix,
  runGit: () => Promise.reject(new Error('no git')), exists: async () => false, gitFolders: async () => [],
  ...change,
});

afterEach(() => {
  onPlatform(realPlatform);
  setRepoHostSource(() => localRepoHost);
  RepoDiscoveryService.clearCache();
});

describe('currentRepoHost', () => {
  it('is what a new GitService runs on', () => {
    expect(currentRepoHost()).toBe(localRepoHost);
    expect(new GitService('/r').repoHost).toBe(localRepoHost);
    const host = server();
    setRepoHostSource(() => host);
    expect(new GitService('/r').repoHost).toBe(host);
  });
});

describe('local paths', () => {
  it('keep their keys', () => {
    const keys = () => ['C:\\Work\\Repo\\', '/Srv/Repo/', '/'].map(pathKey);
    onPlatform('linux');
    expect(keys()).toEqual(['c:/Work/Repo', '/Srv/Repo', '']);
    onPlatform('win32');
    expect(keys()).toEqual(['c:/work/repo', '/srv/repo', '']);
  });
});

describe('paths of a server', () => {
  let host: RepoHost;
  beforeEach(() => {
    host = server();
    setRepoHostSource(() => host);
  });

  it('are compared by its rules, on every platform here', () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      onPlatform(platform);
      host = server();
      expect(samePath('/srv/Repo', '/srv/repo')).toBe(false);
      expect(samePath('/srv/repo/', '/srv/repo')).toBe(true);
      expect(samePath('/srv/a\\b', '/srv/a/b')).toBe(false);
      host = server({ ignoresCase: true });
      expect(samePath('/srv/Repo', '/srv/repo')).toBe(true);
    }
  });

  it('are not those of another machine', () => {
    const keys = [pathKey('/srv/repo')];
    host = server({ id: 'ssh:b' });
    keys.push(pathKey('/srv/repo'));
    setRepoHostSource(() => localRepoHost);
    keys.push(pathKey('/srv/repo'));
    expect(new Set(keys).size).toBe(3);
  });

  it('take a backslash as part of a name', () => {
    expect(pathBelow('/srv/a\\b', '/srv/a')).toBeNull();
    expect(pathBelow('/srv/a/b', '/srv/a')).toBe('/b');
    expect(pathBelow('/srv/a\\/b', '/srv/a\\')).toBe('/b');
    expect(lastSegment('/srv/a\\b/')).toBe('a\\b');
  });

  it('have ~ for the home folder there', () => {
    expect(homeDir()).toBe('/home/dev');
    expect(expandHome('~/wt')).toBe('/home/dev/wt');
    expect(tildePath('/home/dev/wt', homeDir())).toBe('~/wt');
    setRepoHostSource(() => localRepoHost);
    expect(homeDir()).toBe(homedir());
  });

  it('are built as that machine writes them', async () => {
    expect(resolveRepoRelativePath('/srv/repo', 'a\\b/c', 'test')).toBe('/srv/repo/a\\b/c');
    for (const path of ['../x', '/etc/passwd', 'a/../../x']) {
      expect(() => resolveRepoRelativePath('/srv/repo', path, 'test'), path).toThrow('escapes');
    }
    // One that differs from this machine's, whatever that is.
    const other = realPlatform === 'win32' ? posix : win32;
    host = server({ path: other });
    const repo = other === win32 ? 'D:\\srv\\repo' : '/srv/repo';
    expect(resolveRepoRelativePath(repo, 'a/b', 'test')).toBe(other.join(repo, 'a', 'b'));
    expect(await resolveDefaultWorktreePath({ worktreeList: async () => [] }, repo)).toBe(`${repo}-worktrees`);
  });
});

describe('what is kept per repository', () => {
  it('is not shared between two machines with the same path', async () => {
    const git = (name: string) => server({ id: `ssh:${name}`, runGit: async args => (args[0] === 'remote' ? `${name}\n` : '') });
    const services = ['a', 'b'].map(name => new GitService('/srv/same', git(name)));
    const remotes = await Promise.all(services.map(service => service['refs'].getRemoteNames()));
    expect(remotes).toEqual([['a'], ['b']]);
    const reads = await Promise.all(services.map((service, i) => service['sharedReads'].dedupe('x', async () => i)));
    expect(reads).toEqual([0, 1]);
  });
});

describe('repository discovery', () => {
  it('reads the machine of the folder', async () => {
    const runGit = vi.fn<RepoHost['runGit']>(async (args, { cwd }) => {
      if (args[0] === 'rev-parse' && cwd !== '/srv') return cwd;
      if (args[0] === 'config' && cwd === '/srv/b') return 'submodule.s.path\nlib/s\0';
      if (args[0] === 'ls-files') return '160000 abc 0\tlib/s\0';
      throw new Error('fails');
    });
    const gitFolders = vi.fn<RepoHost['gitFolders']>(async () => ['/srv/b', '/srv/A']);
    const host = server({ runGit, gitFolders });
    setRepoHostSource(() => host);
    expect(await RepoDiscoveryService.discoverRepos(['/srv'])).toEqual([
      { path: '/srv/A', name: 'A', type: 'nested' },
      { path: '/srv/b', name: 'b', type: 'nested' },
      { path: '/srv/b/lib/s', name: 's', type: 'submodule' },
    ]);
    expect(gitFolders).toHaveBeenCalledOnce();

    // The same folder on another machine.
    const empty = server({ id: 'ssh:b' });
    setRepoHostSource(() => empty);
    expect(await RepoDiscoveryService.discoverRepos(['/srv'])).toEqual([]);
  });
});

describe('what only works on this machine', () => {
  it('does not start a difftool for a repository elsewhere', async () => {
    const runGit = vi.fn<RepoHost['runGit']>(async () => 'meld\n');
    expect(await new GitService('/srv/repo', server({ runGit })).openExternalDiff({ hash: 'abc1234' }, 'a.txt')).toBe('remote');
    expect(runGit).not.toHaveBeenCalled();
  });

  it('has no Git Flow command for a server', () => {
    const plan = () => gitFlowInstallPlan('darwin', '/usr/local/bin', () => true);
    expect(plan()).not.toBeNull();
    const host = server();
    setRepoHostSource(() => host);
    expect(plan()).toBeNull();
  });
});
