import * as vscode from 'vscode';
import type { GitService } from '../git/git-service';
import type { BranchData } from '../git/types';
import { logWarning } from '../utils/log';

/** What became of a read; `overtaken`: something newer is or will be shown. */
type ReadResult = 'shown' | 'failed' | 'overtaken';

const READ_ATTEMPTS = 3;

/**
 * A sidebar tree whose top level is read from git once and cached until the
 * next refresh, or filled from what the graph panel just read (`show`).
 *
 * Every read carries a ticket: a read that a newer refresh, a `show` or a repo
 * switch has overtaken is dropped, so an older repo's or an older moment's
 * answer never replaces a newer one.
 */
export abstract class CachedTreeProvider<Data, Item extends vscode.TreeItem>
implements vscode.TreeDataProvider<Item>, vscode.Disposable {
  private readonly changeEmitter = new vscode.EventEmitter<Item | undefined | void>();
  readonly onDidChangeTreeData = this.changeEmitter.event;
  /** The top-level items; null until the first read lands. */
  protected roots: Item[] | null = null;
  private pending: Promise<ReadResult> | null = null;
  private fetchId = 0;

  constructor(protected gitService: GitService, private readonly viewName: string) {}

  /** Read this view's data from git. */
  protected abstract read(): Promise<Data>;
  /** This view's part of what the graph panel read. */
  protected abstract pick(data: BranchData): Data;
  /** Rebuild `roots` from fresh data. */
  protected abstract apply(data: Data): void;
  /** Drop caches below the top level, on refresh and on a repo switch. */
  protected clearDetails(): void { /* only views with nested caches need it */ }

  /** Point at another repo. The caller schedules the refresh (see Sidebar.setRepo). */
  setGitService(gitService: GitService): void {
    this.gitService = gitService;
    ++this.fetchId; // a read still running is the old repo's
    this.roots = null;
    this.pending = null;
    this.clearDetails();
  }

  async refresh(): Promise<void> {
    await this.startRead();
  }

  /** Read the list again before acting on one of its items. False when git
   *  failed: what is shown is then older than this call. */
  async reread(): Promise<boolean> {
    for (let attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
      let read: Promise<ReadResult> | null = this.startRead();
      while (read) {
        const result: ReadResult = await read;
        if (result !== 'overtaken') return result === 'shown';
        // A refresh that started later is as good. Without one it was the
        // graph panel's data, which may have been read before this call.
        read = this.pending;
      }
    }
    return false;
  }

  async prefetch(): Promise<void> {
    if (!this.pending) this.pending = this.fetch();
    await this.pending;
  }

  private startRead(): Promise<ReadResult> {
    this.clearDetails();
    this.pending = this.fetch();
    return this.pending;
  }

  /** Show what the graph panel just read, without asking git again. */
  show(data: BranchData): void {
    ++this.fetchId; // a fetch still running is older
    // The nested lists (a remote's branches) are as stale as the roots.
    this.clearDetails();
    this.apply(this.pick(data));
    this.pending = null;
    this.changeEmitter.fire();
  }

  dispose(): void { this.changeEmitter.dispose(); }

  getTreeItem(element: Item): vscode.TreeItem { return element; }

  abstract getChildren(element?: Item): Promise<Item[]>;

  /**
   * The top level for getChildren. Before any refresh it reads once without
   * firing a change event: a failing read would otherwise ask the view to
   * call getChildren again, and again.
   */
  protected async rootItems(): Promise<Item[]> {
    if (this.roots) return this.roots;
    if (this.pending) {
      await this.pending;
      return this.roots ?? [];
    }
    const id = this.fetchId;
    try {
      const data = await this.read();
      if (id === this.fetchId && !this.roots) this.apply(data);
    } catch (err) {
      logWarning(`${this.viewName} view: read failed`, err);
    }
    return this.roots ?? [];
  }

  private async fetch(): Promise<ReadResult> {
    const id = ++this.fetchId;
    let result: ReadResult = 'shown';
    try {
      const data = await this.read();
      if (id === this.fetchId) this.apply(data);
    } catch (err) {
      // Keep showing the last good list.
      result = 'failed';
      logWarning(`${this.viewName} view: refresh failed`, err);
    }
    if (id !== this.fetchId) return 'overtaken';
    this.pending = null;
    this.changeEmitter.fire();
    return result;
  }
}
