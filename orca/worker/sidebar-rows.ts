import type { SidebarRow, SidebarView } from './protocol';
import { EventEmitter } from './vscode/events';
import { TreeItemCollapsibleState, type TreeDataProvider, type TreeItem, type TreeView } from './vscode/tree';

/** The git object an item of the shared views stands for. */
interface ItemData {
  branch?: { name: string };
  tag?: { name: string };
  stash?: { hash?: string; index: number };
  worktree?: { path: string };
  remote?: { name: string };
}

/** Names the item rather than its place, so a click means the same one after
 *  the list has changed. A worktree is also set on a branch checked out in
 *  one, so the branch goes first. */
function rowId(item: TreeItem & ItemData, parent: string): string {
  const { branch, tag, stash, worktree, remote } = item;
  if (branch) return `branch:${branch.name}`;
  if (tag) return `tag:${tag.name}`;
  if (stash) return `stash:${stash.hash ?? stash.index}`;
  if (worktree) return `worktree:${worktree.path}`;
  if (remote) return `remote:${remote.name}`;
  return `${parent}/${item.label}`;
}

export interface RowTreeOptions {
  view: SidebarView;
  /** The rows opened by the user, shared with the other views. */
  opened: Set<string>;
  visible: boolean;
  send(rows: SidebarRow[], reveal?: string): void;
}

/** A tree view as the flat list of rows the sidebar panel draws. */
export class RowTree implements TreeView<unknown> {
  description?: string;
  message?: string;
  private readonly visibility = new EventEmitter<{ readonly visible: boolean }>();
  readonly onDidChangeVisibility = this.visibility.event;
  private readonly subscription: { dispose(): void } | undefined;
  private isVisible: boolean;
  private ticket = 0;
  private sent = '';
  private disposed = false;

  constructor(private readonly provider: TreeDataProvider<unknown>, private readonly options: RowTreeOptions) {
    this.isVisible = options.visible;
    this.subscription = provider.onDidChangeTreeData?.(() => { void this.update(); });
  }

  get visible(): boolean { return this.isVisible && !this.disposed; }

  setVisible(visible: boolean): void {
    if (visible === this.isVisible) return;
    this.isVisible = visible;
    this.visibility.fire({ visible });
    if (visible) void this.update();
  }

  /** The item a row stands for, if the tree still has it. */
  async find(id: string): Promise<TreeItem | undefined> {
    const items = new Map<string, TreeItem>();
    await this.collect(undefined, this.options.view, 0, [], items);
    return items.get(id);
  }

  setOpen(id: string, open: boolean): Promise<void> {
    if (open) this.options.opened.add(id);
    else this.options.opened.delete(id);
    return this.update();
  }

  async reveal(element: unknown): Promise<void> {
    // Parents first: the items hold them, the closed ones have no rows yet.
    const chain: unknown[] = [];
    for (let at: unknown = element; at !== undefined; at = this.provider.getParent?.(at)) chain.unshift(at);
    let id = this.options.view as string;
    for (const item of chain) {
      id = rowId(this.provider.getTreeItem(item), id);
      if (item !== element) this.options.opened.add(id);
    }
    await this.update(id);
  }

  /** Read the tree again. Never rejects: the shared providers log a failing read. */
  async update(reveal?: string): Promise<void> {
    if (!this.visible) return;
    const ticket = ++this.ticket;
    const rows: SidebarRow[] = [];
    const items = new Map<string, TreeItem>();
    await this.collect(undefined, this.options.view, 0, rows, items);
    if (ticket !== this.ticket || !this.visible) return;
    const json = JSON.stringify(rows);
    const target = reveal !== undefined && items.has(reveal) ? reveal : undefined;
    // Most refreshes change one view of the five.
    if (json === this.sent && target === undefined) return;
    this.sent = json;
    this.options.send(rows, target);
  }

  dispose(): void {
    this.disposed = true;
    this.subscription?.dispose();
    this.visibility.dispose();
  }

  private async collect(element: unknown, parent: string, depth: number, rows: SidebarRow[], items: Map<string, TreeItem>): Promise<void> {
    for (const child of await this.provider.getChildren(element)) {
      const item = this.provider.getTreeItem(child);
      const id = rowId(item, parent);
      const folds = item.collapsibleState !== TreeItemCollapsibleState.None;
      const open = folds ? this.options.opened.has(id) : undefined;
      items.set(id, item);
      rows.push({
        id, depth, label: item.label, description: item.description || undefined, tooltip: item.tooltip,
        icon: item.iconPath?.id, context: item.contextValue, open, hasCommand: item.command !== undefined,
      });
      if (open) await this.collect(child, id, depth + 1, rows, items);
    }
  }
}
