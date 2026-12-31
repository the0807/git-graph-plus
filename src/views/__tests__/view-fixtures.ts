// Shared by the sidebar view tests: a vscode mock with what the tree
// providers and the status bar use, and git data builders.
import { vi } from 'vitest';
import type { GitService } from '../../git/git-service';
import type { BranchInfo, LocalBranch, RemoteBranch, RemoteInfo, TagInfo, StashEntry, WorktreeInfo } from '../../git/types';

/** The vscode module for `vi.mock('vscode', async () => (await import('./view-fixtures')).vscodeTreeMock())`. */
export function vscodeTreeMock() {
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
    listeners: Array<(arg: unknown) => void> = [];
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
    workspace: { getConfiguration: () => ({ get: (_key: string, fallback?: unknown) => fallback }) },
    window: {
      createStatusBarItem: vi.fn(() => ({
        text: '', command: '', tooltip: '', show: vi.fn(), dispose: vi.fn(),
      })),
    },
  };
}

export function branch(name: string, over: Partial<LocalBranch> = {}): LocalBranch {
  return { name, current: false, ahead: 0, behind: 0, hash: 'h'.repeat(40), ...over };
}

export function remoteBranch(name: string, remote: string): RemoteBranch {
  return { name, remote, hash: 'h'.repeat(40) };
}

export function mockSvc(over: Partial<Record<keyof GitService, unknown>> & { rootPath?: string } = {}): GitService {
  return {
    rootPath: over.rootPath ?? '/repo',
    branches: vi.fn(async () => (over.branches as BranchInfo[]) ?? []),
    remotes: vi.fn(async () => (over.remotes as RemoteInfo[]) ?? []),
    tags: vi.fn(async () => (over.tags as TagInfo[]) ?? []),
    stashList: vi.fn(async () => (over.stashList as StashEntry[]) ?? []),
    worktreeList: vi.fn(async () => (over.worktreeList as WorktreeInfo[]) ?? []),
  } as unknown as GitService;
}

export const themeId = (i: { iconPath?: unknown }) => (i.iconPath as { id: string }).id;
