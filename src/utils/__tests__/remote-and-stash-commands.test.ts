import { describe, it, expect, vi, beforeEach } from 'vitest';

// Minimal vscode surface for git-uri, open-remote and stash-multi-diff.
const h = vi.hoisted(() => ({
  openExternal: vi.fn(async () => true),
  executeCommand: vi.fn(async () => undefined),
  showInformationMessage: vi.fn(),
}));

vi.mock('vscode', () => {
  const uri = (fsPath: string, extra: Record<string, string> = {}) => ({
    scheme: 'file', fsPath, path: fsPath, query: '', ...extra,
    with(change: Record<string, string>) { return uri(this.fsPath, { ...extra, ...change }); },
  });
  return {
    Uri: { file: (p: string) => uri(p), parse: (s: string) => ({ toString: () => s }) },
    env: { openExternal: h.openExternal },
    commands: { executeCommand: h.executeCommand },
    window: { showInformationMessage: h.showInformationMessage },
    l10n: { t: (id: string, ...args: unknown[]) => `${id}:${args.join(',')}` },
  };
});

import { toGitUri } from '../git-uri';
import { openRemoteInBrowser } from '../open-remote';
import { openStashInMultiDiff } from '../stash-multi-diff';
import type { GitService } from '../../git/git-service';

beforeEach(() => { vi.clearAllMocks(); });

describe('toGitUri', () => {
  it('builds the git: URI the built-in Git extension understands', () => {
    const u = toGitUri('/repo/src/a.ts', 'HEAD') as unknown as { scheme: string; fsPath: string; query: string };
    expect(u.scheme).toBe('git');
    expect(u.fsPath).toBe('/repo/src/a.ts');
    expect(JSON.parse(u.query)).toEqual({ path: '/repo/src/a.ts', ref: 'HEAD' });
  });
});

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

describe('openStashInMultiDiff', () => {
  const stash = { index: 1, hash: 'abc', message: 'WIP' };

  it('opens the stash changes in the multi-diff editor', async () => {
    const git = {
      rootPath: '/repo',
      getStashDiffEntries: vi.fn(async () => [
        { path: 'a.ts', leftRef: 'abc^1', rightRef: 'abc' },
        { path: 'new.ts', oldPath: 'old.ts', leftRef: 'abc^1', rightRef: 'abc' },
      ]),
    } as unknown as GitService;
    await openStashInMultiDiff(git, stash);
    expect(h.executeCommand).toHaveBeenCalledTimes(1);
    const [command, title, resources] = h.executeCommand.mock.calls[0] as unknown as [string, string, Array<Array<{ fsPath: string; query: string }>>];
    expect(command).toBe('vscode.changes');
    expect(title).toBe('stash@{1}: WIP');
    expect(resources).toHaveLength(2);
    // A rename diffs the old path on the left against the new path on the right.
    expect(JSON.parse(resources[1][1].query)).toEqual({ path: expect.stringContaining('old.ts'), ref: 'abc^1' });
    expect(JSON.parse(resources[1][2].query)).toEqual({ path: expect.stringContaining('new.ts'), ref: 'abc' });
  });

  it('says so instead of opening an empty editor when the stash has no changes', async () => {
    const git = { rootPath: '/repo', getStashDiffEntries: vi.fn(async () => []) } as unknown as GitService;
    await openStashInMultiDiff(git, stash);
    expect(h.executeCommand).not.toHaveBeenCalled();
    expect(h.showInformationMessage).toHaveBeenCalledTimes(1);
  });
});
