import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

// The sidebar TreeDataProviders are vscode-bound but their real work — mapping
// git data into a sorted/grouped tree of TreeItems — is plain logic. A small
// vscode mock (TreeItem/ThemeIcon/EventEmitter/enums) lets us test it.
vi.mock('vscode', () => {
  class TreeItem {
    contextValue?: string;
    iconPath?: unknown;
    description?: string | boolean;
    tooltip?: string;
    command?: { command: string; title: string; arguments?: unknown[] };
    constructor(public label: string, public collapsibleState: number) {}
  }
  class ThemeIcon { constructor(public id: string) {} }
  class EventEmitter {
    private listeners: Array<(arg: unknown) => void> = [];
    event = (cb: (arg: unknown) => void) => { this.listeners.push(cb); return { dispose: () => {} }; };
    fire = (arg?: unknown) => { this.listeners.forEach(l => l(arg)); };
    dispose = () => { this.listeners = []; };
  }
  return {
    TreeItem,
    ThemeIcon,
    EventEmitter,
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    commands: { executeCommand: vi.fn() },
    StatusBarAlignment: { Left: 1, Right: 2 },
    l10n: { t: (s: string) => s },
    env: { language: 'en' },
    window: {
      createStatusBarItem: vi.fn(() => ({
        text: '', command: '', tooltip: '', show: vi.fn(), dispose: vi.fn(),
      })),
    },
  };
});

import * as vscode from 'vscode';
import { BranchesViewProvider } from '../branches-view';
import { RemotesViewProvider } from '../remotes-view';
import { TagsViewProvider } from '../tags-view';
import { StashesViewProvider } from '../stashes-view';
import { WorktreesViewProvider } from '../worktrees-view';
import { initL10n } from '../../utils/l10n';
import { resolve } from 'path';
import { StatusBarManager } from '../status-bar';
import type { GitService } from '../../git/git-service';
import type { BranchInfo, RemoteInfo, TagInfo, StashEntry, WorktreeInfo } from '../../git/types';

function branch(name: string, over: Partial<BranchInfo> = {}): BranchInfo {
  return { name, current: false, ahead: 0, behind: 0, hash: 'h'.repeat(40), ...over };
}

function mockSvc(over: Partial<Record<keyof GitService, unknown>> & { rootPath?: string } = {}): GitService {
  return {
    rootPath: over.rootPath ?? '/repo',
    branches: vi.fn(async () => (over.branches as BranchInfo[]) ?? []),
    remotes: vi.fn(async () => (over.remotes as RemoteInfo[]) ?? []),
    tags: vi.fn(async () => (over.tags as TagInfo[]) ?? []),
    stashList: vi.fn(async () => (over.stashList as StashEntry[]) ?? []),
    worktreeList: vi.fn(async () => (over.worktreeList as WorktreeInfo[]) ?? []),
  } as unknown as GitService;
}

const themeId = (i: { iconPath?: unknown }) => (i.iconPath as { id: string }).id;

describe('BranchesViewProvider', () => {
  it('groups slashed branches into folders and sorts primary branches first', async () => {
    const svc = mockSvc({ branches: [
      branch('feature/login'),
      branch('zeta'),
      branch('main'),
    ] });
    const p = new BranchesViewProvider(svc);
    const roots = await p.getChildren();
    // Order: primary 'main', then 'zeta', then the 'feature' folder.
    expect(roots.map(r => r.label)).toEqual(['main', 'zeta', 'feature']);
    // The folder expands to its leaf.
    const folder = roots.find(r => r.label === 'feature')!;
    const children = await p.getChildren(folder);
    expect(children.map(c => c.label)).toEqual(['login']);
    expect(folder.contextValue).toBe('branch-folder');
    expect(themeId(folder)).toBe('folder');
  });

  it('tells a branch checked out in a linked worktree apart, for its Remove Worktree item', async () => {
    const wt = (b: string, isMain: boolean) => ({ path: `/${b}`, hash: 'h', branch: b, detached: false, locked: false, prunable: false, isMain });
    const svc = mockSvc({
      branches: [branch('main', { current: true }), branch('feat'), branch('dev')],
      worktreeList: [wt('main', true), wt('feat', false)],
    });
    const p = new BranchesViewProvider(svc);
    p.refresh();
    await (p as unknown as { pending: Promise<void> }).pending;
    const items = await p.getChildren();
    const byName = (n: string) => items.find(i => i.label === n) as { contextValue?: string; worktree?: { path: string } };
    expect(byName('main').contextValue).toBe('branch-current');
    expect(byName('feat')).toMatchObject({ contextValue: 'branch-worktree', worktree: { path: '/feat' } });
    expect(byName('dev').contextValue).toBe('branch');
  });

  it('marks the current branch and renders ahead/behind badges', async () => {
    const svc = mockSvc({ branches: [branch('main', { current: true, ahead: 2, behind: 1, upstream: 'origin/main' })] });
    const p = new BranchesViewProvider(svc);
    // refresh() goes through doFetch, which also pushes the setContext key.
    p.refresh();
    await (p as unknown as { pending: Promise<void> }).pending;
    const [item] = await p.getChildren();
    expect(item.contextValue).toBe('branch-current');
    expect(themeId(item)).toBe('check');
    // l10n is mocked to return the key.
    expect(item.description).toBe('branchCurrent ↑2 ↓1');
    // A click shows the branch in the graph instead of popping a QuickPick.
    expect(item.command?.command).toBe('gitGraphPlus.showRefInGraph');
    expect(item.command?.arguments).toEqual([{ hash: 'h'.repeat(40) }]);
    expect(p.getCurrentItem()?.label).toBe('main');
    // setContext is pushed so the sidebar shows Push vs Publish correctly.
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith('setContext', 'gitGraphPlus.currentBranchHasUpstream', true);
  });

  it('excludes remote branches and returns [] on error', async () => {
    const svc = mockSvc({ branches: [branch('local'), branch('origin/x', { remote: 'origin' })] });
    expect((await new BranchesViewProvider(svc).getChildren()).map(i => i.label)).toEqual(['local']);

    const failing = mockSvc();
    (failing.branches as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'));
    expect(await new BranchesViewProvider(failing).getChildren()).toEqual([]);
  });

  it('refresh fires onDidChangeTreeData once the fetch settles', async () => {
    const p = new BranchesViewProvider(mockSvc({ branches: [branch('main')] }));
    const spy = vi.fn();
    p.onDidChangeTreeData(spy);
    p.refresh();
    await (p as unknown as { pending: Promise<void> }).pending;
    expect(spy).toHaveBeenCalled();
  });
});

describe('RemotesViewProvider', () => {
  it('lists remotes, then their branches sorted with main/master first', async () => {
    const svc = mockSvc({
      remotes: [{ name: 'origin', fetchUrl: 'f', pushUrl: 'p' }],
      branches: [
        branch('origin/zeta', { remote: 'origin' }),
        branch('origin/main', { remote: 'origin' }),
      ],
    });
    const p = new RemotesViewProvider(svc);
    const [remote] = await p.getChildren();
    expect(remote.label).toBe('origin');
    expect(remote.contextValue).toBe('remote');
    const branches = await p.getChildren(remote);
    expect(branches.map(b => b.label)).toEqual(['main', 'zeta']);
    expect(branches[0].contextValue).toBe('remote-branch');
  });

  it('groups remote branches into folders by "/", like the Branches view', async () => {
    const svc = mockSvc({
      remotes: [{ name: 'origin', fetchUrl: 'f', pushUrl: 'p' }, { name: 'up/stream', fetchUrl: 'f', pushUrl: 'p' }],
      branches: [
        branch('origin/feature/zeta', { remote: 'origin' }),
        branch('origin/feature/deep/a', { remote: 'origin' }),
        branch('origin/Bugfix/x', { remote: 'origin' }),
        branch('origin/main', { remote: 'origin' }),
        branch('origin/dev', { remote: 'origin' }),
        branch('origin/alpha', { remote: 'origin' }),
        branch('up/stream/release/1.0', { remote: 'up/stream' }),
      ],
    });
    const p = new RemotesViewProvider(svc);
    const [origin, upstream] = await p.getChildren();
    const top = await p.getChildren(origin);
    // Branches first (primary names on top, as in the Branches view), then
    // folders, each sorted case-insensitively.
    expect(top.map(i => i.label)).toEqual(['dev', 'main', 'alpha', 'Bugfix', 'feature']);
    expect(top[3].contextValue).toBe('remote-branch-folder');
    const feature = await p.getChildren(top[4]);
    expect(feature.map(i => i.label)).toEqual(['zeta', 'deep']);
    expect(feature[0].contextValue).toBe('remote-branch');
    expect(feature[0].tooltip).toBe('origin/feature/zeta');
    expect((await p.getChildren(feature[1])).map(i => i.label)).toEqual(['a']);
    // A remote name with a slash is not split into folders itself.
    const up = await p.getChildren(upstream);
    expect(up.map(i => i.label)).toEqual(['release']);
    expect((await p.getChildren(up[0])).map(i => i.label)).toEqual(['1.0']);
  });

  it('caches per-remote branch lookups', async () => {
    const svc = mockSvc({
      remotes: [{ name: 'origin', fetchUrl: 'f', pushUrl: 'p' }],
      branches: [branch('origin/main', { remote: 'origin' })],
    });
    const p = new RemotesViewProvider(svc);
    const [remote] = await p.getChildren();
    await p.getChildren(remote);
    await p.getChildren(remote);
    // branches() called once for the first expansion, then served from cache.
    expect(svc.branches).toHaveBeenCalledTimes(1);
  });
});

describe('TagsViewProvider', () => {
  it('maps tags to items with short-hash description and a show-in-graph click', async () => {
    // tags() returns git's %(objectname:short): with core.abbrev=10 that is 10
    // chars, and the view shows it as git abbreviated it.
    const tags: TagInfo[] = [{ name: 'v1.0', hash: 'abcdef1234', isAnnotated: true, message: 'release' }];
    const items = await new TagsViewProvider(mockSvc({ tags })).getChildren();
    expect(items[0].label).toBe('v1.0');
    expect(items[0].description).toBe('abcdef1234');
    expect(items[0].command?.command).toBe('gitGraphPlus.showRefInGraph');
    expect(items[0].command?.arguments).toEqual([{ hash: 'abcdef1234' }]);
    expect(themeId(items[0])).toBe('tag');
  });
});

describe('StashesViewProvider', () => {
  it('labels stashes by index and carries the message', async () => {
    const stashList: StashEntry[] = [{ index: 0, message: 'WIP', date: '2024-01-01', hash: 'abc123' }];
    const items = await new StashesViewProvider(mockSvc({ stashList })).getChildren();
    expect(items[0].label).toBe('stash@{0}');
    expect(items[0].description).toBe('WIP');
    expect(items[0].command?.command).toBe('gitGraphPlus.showStashInGraph');
    expect(items[0].command?.arguments).toEqual([{ stash: stashList[0], index: 0 }]);
  });

  it('shows a readable date in the tooltip, not the raw ISO string', async () => {
    const stashList: StashEntry[] = [{ index: 0, message: 'WIP', date: '2024-01-15T10:00:00+09:00', hash: 'abc123' }];
    const items = await new StashesViewProvider(mockSvc({ stashList })).getChildren();
    const tip = String(items[0].tooltip);
    expect(tip.startsWith('WIP\n')).toBe(true);
    expect(tip).not.toContain('2024-01-15T10:00:00');
    expect(tip).toContain('2024');
  });
});

describe('WorktreesViewProvider', () => {
  // The English bundle fills in the ids the vscode mock hands back.
  beforeAll(() => initL10n(resolve(__dirname, '../../..')));
  // A folder without a bundle: the other suites keep seeing bare ids.
  afterAll(() => initL10n(resolve(__dirname, 'no-such-dir')));

  it('labels the main worktree and shows a repo-relative path for linked ones', async () => {
    const worktreeList: WorktreeInfo[] = [
      { path: '/repo', branch: 'main', isMain: true, detached: false, locked: false, prunable: false, hash: 'h' },
      { path: '/repo/wt-feature', branch: 'feature', isMain: false, detached: false, locked: false, prunable: false, hash: 'h' },
    ];
    const items = await new WorktreesViewProvider(mockSvc({ worktreeList, rootPath: '/repo' })).getChildren();
    expect(items[0].label).toBe('main (main)');
    expect(themeId(items[0])).toBe('home');
    expect(items[1].label).toBe('feature');
    expect(items[1].description).toBe('./wt-feature');
  });

  it('shows a repo-relative path on Windows, where git writes / and the repo path has \\', async () => {
    const worktreeList: WorktreeInfo[] = [
      { path: 'C:/repo/wt', branch: 'x', isMain: false, detached: false, locked: false, prunable: false, hash: 'h' },
    ];
    const items = await new WorktreesViewProvider(mockSvc({ worktreeList, rootPath: 'c:\\repo' })).getChildren();
    expect(items[0].description).toBe('./wt');
  });

  it('shows a lock icon for a locked worktree', async () => {
    const worktreeList: WorktreeInfo[] = [
      { path: '/repo/wt', branch: 'x', isMain: false, detached: false, locked: true, prunable: false, hash: 'h' },
    ];
    const items = await new WorktreesViewProvider(mockSvc({ worktreeList })).getChildren();
    expect(themeId(items[0])).toBe('lock');
  });

  it('says in its tooltip where a worktree is, its branch and its state', async () => {
    const worktreeList: WorktreeInfo[] = [
      { path: '/repo/wt', branch: '', isMain: false, detached: true, locked: true, prunable: true, hash: 'h' },
    ];
    const items = await new WorktreesViewProvider(mockSvc({ worktreeList })).getChildren();
    expect(items[0].tooltip).toBe('Path: /repo/wt\nBranch: (detached)\nLocked\nCan be pruned');
  });
});

// The five tree providers share CachedTreeProvider's lifecycle (refresh → fetchId-
// guarded doFetch → fire event; prefetch reuse; setGitService reset; dispose;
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
    refresh(): void;
    prefetch(): Promise<void>;
    setGitService(s: GitService): void;
    dispose(): void;
    onDidChangeTreeData(cb: () => void): unknown;
    getChildren(): Promise<unknown[]>;
  };

  it('refresh runs doFetch and fires the change event', async () => {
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

describe('StatusBarManager', () => {
  it('creates a right-aligned status item wired to the open command, and disposes it', () => {
    const createFn = vscode.window.createStatusBarItem as unknown as ReturnType<typeof vi.fn>;
    const mgr = new StatusBarManager();
    expect(createFn).toHaveBeenCalledWith('gitGraphPlus.open', 2 /* Right */, 0);
    const item = createFn.mock.results.at(-1)!.value;
    expect(item.name).toBe('Git Graph+');
    expect(item.text).toBe('$(git-merge)');
    expect(item.command).toBe('gitGraphPlus.open');
    // The same words as the Open command (l10n is mocked to return the key).
    expect(item.tooltip).toBe('openGitGraphPlus');
    expect(item.show).toHaveBeenCalled();
    mgr.dispose();
    expect(item.dispose).toHaveBeenCalled();
  });
});

describe('show (data the graph panel just read)', () => {
  const data = {
    head: { detached: false, hash: 'h' },
    branches: [branch('main', { current: true }), branch('origin/main', { remote: 'origin' })],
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
