import type { Event } from './events';

export enum TreeItemCollapsibleState { None = 0, Collapsed = 1, Expanded = 2 }

export class ThemeIcon {
  constructor(readonly id: string) {}
}

export interface Command { title: string; command: string; arguments?: unknown[] }

export class TreeItem {
  contextValue?: string;
  iconPath?: ThemeIcon;
  description?: string;
  tooltip?: string;
  command?: Command;

  constructor(public label: string, public collapsibleState: TreeItemCollapsibleState = TreeItemCollapsibleState.None) {}
}

export interface TreeDataProvider<T> {
  readonly onDidChangeTreeData?: Event<T | undefined | void>;
  getTreeItem(element: T): TreeItem;
  getChildren(element?: T): PromiseLike<T[]>;
  getParent?(element: T): T | undefined;
}

export interface TreeView<T> {
  readonly visible: boolean;
  readonly onDidChangeVisibility: Event<{ readonly visible: boolean }>;
  description?: string;
  message?: string;
  reveal(element: T, options?: { select?: boolean; focus?: boolean; expand?: boolean }): PromiseLike<void>;
  dispose(): void;
}

/** What shows the tree views of one sidebar and holds its commands. */
export interface TreeHost {
  createTreeView(id: string, provider: TreeDataProvider<unknown>): TreeView<unknown>;
  readonly commands: Map<string, (...args: never[]) => unknown>;
  setContext(key: string, value: unknown): void;
}
