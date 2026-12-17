import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ openExternal: vi.fn(async () => true) }));

vi.mock('vscode', () => ({
  Uri: { parse: (s: string) => ({ toString: () => s }) },
  env: { openExternal: h.openExternal },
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

  it('throws when the remote URL has no web page', async () => {
    const git = { getRemoteWebSourceUrl: vi.fn(async () => '/srv/git/repo.git') } as unknown as GitService;
    await expect(openRemoteInBrowser(git, 'local')).rejects.toThrow();
    expect(h.openExternal).not.toHaveBeenCalled();
  });
});
