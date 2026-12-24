import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ openExternal: vi.fn(async () => true), settings: {} as Record<string, unknown> }));

vi.mock('vscode', () => ({
  Uri: { parse: (s: string) => ({ toString: () => s }) },
  env: { openExternal: h.openExternal },
  workspace: { getConfiguration: () => ({ get: (key: string, fallback?: unknown) => h.settings[key] ?? fallback }) },
  l10n: { t: (id: string, ...args: unknown[]) => `${id}:${args.join(',')}` },
}));

import { openRemoteInBrowser } from '../open-remote';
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
