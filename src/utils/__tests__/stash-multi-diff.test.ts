import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  executeCommand: vi.fn(async () => undefined),
  showInformationMessage: vi.fn(),
}));

vi.mock('vscode', () => {
  const uri = (fsPath: string, extra: Record<string, string> = {}) => ({
    scheme: 'file', fsPath, path: fsPath, query: '', ...extra,
    with(change: Record<string, string>) { return uri(this.fsPath, { ...extra, ...change }); },
  });
  return {
    Uri: { file: (p: string) => uri(p) },
    commands: { executeCommand: h.executeCommand },
    window: { showInformationMessage: h.showInformationMessage },
    l10n: { t: (id: string, ...args: unknown[]) => `${id}:${args.join(',')}` },
  };
});

import { openStashInMultiDiff } from '../stash-multi-diff';
import type { GitService } from '../../git/git-service';

beforeEach(() => { vi.clearAllMocks(); });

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
