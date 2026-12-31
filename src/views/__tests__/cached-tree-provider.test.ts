import { describe, it, expect, vi } from 'vitest';

vi.mock('vscode', async () => (await import('./view-fixtures')).vscodeTreeMock());

import * as vscode from 'vscode';
import { CachedTreeProvider } from '../cached-tree-provider';
import type { GitService } from '../../git/git-service';
import type { BranchData, StashEntry } from '../../git/types';
import { BranchesViewProvider } from '../branches-view';
import { RemotesViewProvider } from '../remotes-view';
import { TagsViewProvider } from '../tags-view';
import { StashesViewProvider } from '../stashes-view';
import { WorktreesViewProvider } from '../worktrees-view';
import { branch, mockSvc, remoteBranch } from './view-fixtures';

/** A view over git's tag names: the smallest real subclass. */
class NamesProvider extends CachedTreeProvider<string[], vscode.TreeItem> {
  constructor(git: GitService) { super(git, 'names'); }
  protected read(): Promise<string[]> { return this.gitService.tags().then(tags => tags.map(t => t.name)); }
  protected pick(data: BranchData): string[] { return data.tags.map(t => t.name); }
  protected apply(names: string[]): void { this.roots = names.map(n => new vscode.TreeItem(n)); }
  getChildren(): Promise<vscode.TreeItem[]> { return this.rootItems(); }
}

/** A git service whose tags() answers only when the test says so. */
function deferredService() {
  const answers: Array<(names: string[]) => void> = [];
  const git = {
    tags: vi.fn(() => new Promise(resolve => {
      answers.push(names => resolve(names.map(name => ({ name, hash: 'h', isAnnotated: false }))));
    })),
  } as unknown as GitService;
  return { git, answers };
}

const labels = async (p: NamesProvider) => (await p.getChildren()).map(i => i.label);
const panelData = (tag: string) => ({ tags: [{ name: tag, hash: 'h', isAnnotated: false }] }) as unknown as BranchData;

describe('CachedTreeProvider', () => {
  it('drops a refresh that a repo switch overtook', async () => {
    const old = deferredService();
    const p = new NamesProvider(old.git);
    const refresh = p.refresh();
    p.setGitService(deferredService().git);
    p.show(panelData('new-repo'));
    old.answers[0](['old-repo']);
    await refresh;
    expect(await labels(p)).toEqual(['new-repo']);
  });

  it('drops a refresh that the graph panel\'s newer data overtook', async () => {
    const svc = deferredService();
    const p = new NamesProvider(svc.git);
    const refresh = p.refresh();
    p.show(panelData('newer'));
    svc.answers[0](['older']);
    await refresh;
    expect(await labels(p)).toEqual(['newer']);
  });

  it('rereads when the graph panel\'s data, perhaps older, overtook the read', async () => {
    const svc = deferredService();
    const p = new NamesProvider(svc.git);
    const reread = p.reread();
    p.show(panelData('older'));
    svc.answers[0](['dropped']);
    await vi.waitFor(() => expect(svc.answers).toHaveLength(2));
    svc.answers[1](['now']);
    expect(await reread).toBe(true);
    expect(await labels(p)).toEqual(['now']);
  });

  it('takes a later refresh for the reread it overtook', async () => {
    const svc = deferredService();
    const p = new NamesProvider(svc.git);
    const reread = p.reread();
    const refresh = p.refresh();
    svc.answers[0](['dropped']);
    await new Promise(resolve => setTimeout(resolve));
    svc.answers[1](['now']);
    await refresh;
    expect(await reread).toBe(true);
    expect(svc.answers).toHaveLength(2);
    expect(await labels(p)).toEqual(['now']);
  });

  it('drops a first read that a repo switch overtook', async () => {
    const old = deferredService();
    const p = new NamesProvider(old.git);
    const first = p.getChildren();
    p.setGitService(deferredService().git);
    old.answers[0](['old-repo']);
    expect(await first).toEqual([]);
    p.show(panelData('new-repo'));
    expect(await labels(p)).toEqual(['new-repo']);
  });

  it('shares a pending refresh with the first read instead of asking git twice', async () => {
    const svc = deferredService();
    const p = new NamesProvider(svc.git);
    const refresh = p.refresh();
    const first = p.getChildren();
    svc.answers[0](['v1']);
    await refresh;
    expect((await first).map(i => i.label)).toEqual(['v1']);
    expect(svc.git.tags).toHaveBeenCalledTimes(1);
  });

  it('keeps the last good list when a refresh fails', async () => {
    const git = { tags: vi.fn().mockResolvedValueOnce([{ name: 'v1', hash: 'h', isAnnotated: false }]).mockRejectedValue(new Error('boom')) } as unknown as GitService;
    const p = new NamesProvider(git);
    await p.refresh();
    await p.refresh();
    expect(await labels(p)).toEqual(['v1']);
  });

  it('drops the nested caches when it shows the graph panel\'s data, as a refresh does', () => {
    const cleared = vi.fn();
    class Nested extends NamesProvider { protected override clearDetails(): void { cleared(); } }
    const p = new Nested(deferredService().git);
    p.show(panelData('v1'));
    expect(cleared).toHaveBeenCalledTimes(1);
  });
});

// The five tree providers share CachedTreeProvider's lifecycle (refresh → fetchId-
// guarded fetch → fire event; prefetch reuse; setGitService reset; dispose;
// getChildren error fallback). One parametrised suite exercises all of them.
const DATA_METHODS = ['branches', 'remotes', 'tags', 'stashList', 'worktreeList'] as const;
const lifecycleCases = [
  { name: 'branches', make: (s: GitService) => new BranchesViewProvider(s), data: { branches: [branch('main')] } },
  { name: 'remotes', make: (s: GitService) => new RemotesViewProvider(s), data: { remotes: [{ name: 'origin', fetchUrl: 'f', pushUrl: 'p' }] } },
  { name: 'tags', make: (s: GitService) => new TagsViewProvider(s), data: { tags: [{ name: 'v1', hash: 'a'.repeat(40), isAnnotated: false }] } },
  { name: 'stashes', make: (s: GitService) => new StashesViewProvider(s), data: { stashList: [{ index: 0, message: 'm', date: 'd' }] } },
  { name: 'worktrees', make: (s: GitService) => new WorktreesViewProvider(s), data: { worktreeList: [{ path: '/repo', branch: 'main', isMain: true, detached: false, locked: false, prunable: false, hash: 'h' }] } },
];

describe.each(lifecycleCases)('$name provider lifecycle', ({ make, data }) => {
  type Provider = ReturnType<typeof make> & {
    refresh(): Promise<void>;
    prefetch(): Promise<void>;
    setGitService(s: GitService): void;
    dispose(): void;
    onDidChangeTreeData(cb: () => void): unknown;
    getChildren(): Promise<unknown[]>;
  };

  it('refresh reads and fires the change event', async () => {
    const p = make(mockSvc(data)) as Provider;
    const spy = vi.fn();
    p.onDidChangeTreeData(spy);
    p.refresh();
    await p.prefetch(); // returns the in-flight refresh
    expect(spy).toHaveBeenCalled();
  });

  it('prefetch starts a fetch when none is pending', async () => {
    const p = make(mockSvc(data)) as Provider;
    await p.prefetch();
    expect((await p.getChildren()).length).toBeGreaterThan(0);
  });

  it('setGitService swaps the service and drops the old repo\'s data, leaving the refresh to the caller', async () => {
    const p = make(mockSvc(data)) as Provider;
    await p.getChildren();
    const next = mockSvc(data);
    p.setGitService(next);
    const method = DATA_METHODS.find(m => m in data)!;
    expect(next[method]).not.toHaveBeenCalled();
    expect((await p.getChildren()).length).toBeGreaterThan(0);
    expect(next[method]).toHaveBeenCalled();
  });

  it('dispose does not throw', () => {
    expect(() => (make(mockSvc(data)) as Provider).dispose()).not.toThrow();
  });

  it('getChildren returns [] when the service throws', async () => {
    const svc = mockSvc();
    for (const m of DATA_METHODS) (svc[m] as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'));
    expect(await (make(svc) as Provider).getChildren()).toEqual([]);
  });
});

describe('show (data the graph panel just read)', () => {
  const data = {
    head: { detached: false, hash: 'h' },
    branches: [branch('main', { current: true }), remoteBranch('origin/main', 'origin')],
    tags: [{ name: 'v1', hash: 'h', isAnnotated: false }],
    remotes: [{ name: 'origin', fetchUrl: 'u', pushUrl: 'u' }],
    stashes: [{ index: 0, message: 'wip', hash: 's' } as StashEntry],
    worktrees: [{ path: '/repo', hash: 'h', branch: 'main', detached: false, locked: false, prunable: false, isMain: true }],
  };

  it.each([
    ['branches', (svc: GitService) => new BranchesViewProvider(svc), 'branches', ['main']],
    ['remotes', (svc: GitService) => new RemotesViewProvider(svc), 'remotes', ['origin']],
    ['tags', (svc: GitService) => new TagsViewProvider(svc), 'tags', ['v1']],
    ['stashes', (svc: GitService) => new StashesViewProvider(svc), 'stashList', 1],
    ['worktrees', (svc: GitService) => new WorktreesViewProvider(svc), 'worktreeList', 1],
  ] as const)('the %s view lists it without asking git', async (_name, make, method, expected) => {
    const svc = mockSvc();
    const p = make(svc);
    const changed = vi.fn();
    p.onDidChangeTreeData(changed);
    p.show(data);
    const items = await (p.getChildren as () => Promise<Array<{ label: string }>>)();
    if (typeof expected === 'number') expect(items).toHaveLength(expected);
    else expect(items.map(i => i.label)).toEqual(expected);
    expect((svc as unknown as Record<string, ReturnType<typeof vi.fn>>)[method]).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalled();
  });
});
