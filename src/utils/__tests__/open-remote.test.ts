import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ openExternal: vi.fn(async () => true), showInformationMessage: vi.fn(), settings: {} as Record<string, unknown> }));

vi.mock('vscode', () => ({
  Uri: { parse: (s: string) => ({ toString: () => s }) },
  env: { openExternal: h.openExternal },
  window: { showInformationMessage: h.showInformationMessage },
  workspace: { getConfiguration: () => ({ get: (key: string, fallback?: unknown) => h.settings[key] ?? fallback }) },
  l10n: { t: (id: string, ...args: unknown[]) => `${id}:${args.join(',')}` },
}));

import { openPullRequestPage, openRemoteInBrowser } from '../open-remote';
import type { GitService } from '../../git/git-service';

beforeEach(() => { vi.clearAllMocks(); });

describe('openRemoteInBrowser', () => {
  it('opens the web page of a remote', async () => {
    const git = { getRemoteWebSourceUrl: vi.fn(async () => 'git@github.com:owner/repo.git') } as unknown as GitService;
    await openRemoteInBrowser(git, 'origin');
    expect(git.getRemoteWebSourceUrl).toHaveBeenCalledWith('origin');
    expect(h.openExternal).toHaveBeenCalledTimes(1);
    const [opened] = h.openExternal.mock.calls[0] as unknown as [{ toString(): string }];
    expect(opened.toString()).toBe('https://github.com/owner/repo');
  });

  it('takes the paths of the forge that repoLinkHosts names', async () => {
    h.settings = { repoLinkHosts: { 'git.corp.com': 'bitbucket' } };
    try {
      const git = { getRemoteWebSourceUrl: vi.fn(async () => 'git@git.corp.com:PROJ/app.git') } as unknown as GitService;
      await openRemoteInBrowser(git, 'origin');
      const [opened] = h.openExternal.mock.calls[0] as unknown as [{ toString(): string }];
      expect(opened.toString()).toBe('https://git.corp.com/projects/PROJ/repos/app');
    } finally {
      h.settings = {};
    }
  });

  it('throws when the remote URL has no web page', async () => {
    const git = { getRemoteWebSourceUrl: vi.fn(async () => '/srv/git/repo.git') } as unknown as GitService;
    await expect(openRemoteInBrowser(git, 'local')).rejects.toThrow();
    expect(h.openExternal).not.toHaveBeenCalled();
  });
});

describe('openPullRequestPage', () => {
  const branches = [
    { name: 'feat', upstream: 'origin/feature', ahead: 2 }, { name: 'fresh', upstream: 'origin/main', ahead: 1 },
    { name: 'gone', upstream: 'origin/gone', upstreamGone: true, ahead: 0 }, { name: 'local', ahead: 0 },
    { name: 'onLocal', upstream: 'feature/x', upstreamIsLocal: true, ahead: 1 },
  ];
  const gitOf = (url: string) => ({
    branches: async () => branches, remotes: async () => [{ name: 'origin' }], defaultBranch: async () => 'main', getRemoteWebSourceUrl: async () => url,
  }) as unknown as GitService;
  const github = gitOf('git@github.com:o/r.git');

  it('hands the address over as a string, so that a # in a branch name survives', async () => {
    await openPullRequestPage(github, 'x/#1', 'origin');
    expect(h.openExternal.mock.calls).toEqual([['https://github.com/o/r/pull/new/x/%231']]);
    expect(h.showInformationMessage).not.toHaveBeenCalled();
  });

  it("goes by a local branch's upstream, and tells what isn't pushed", async () => {
    await openPullRequestPage(github, 'feat');
    expect(h.openExternal.mock.calls).toEqual([['https://github.com/o/r/pull/new/feature']]);
    expect(h.showInformationMessage).toHaveBeenCalledWith('pullRequestUnpushed:feat,2');
  });

  it('asks to push first a branch that is not on the remote under its own name', async () => {
    for (const name of ['fresh', 'gone', 'local', 'onLocal']) await expect(openPullRequestPage(github, name), name).rejects.toThrow('pullRequestNotPushed');
    expect(h.openExternal).not.toHaveBeenCalled();
  });

  it('says so when the host is not known', async () => {
    await expect(openPullRequestPage(gitOf('git@git.corp.com:o/r.git'), 'feat')).rejects.toThrow('pullRequestHostUnknown');
  });
});
