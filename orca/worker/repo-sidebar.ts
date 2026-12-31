import { currentRepoHost } from '../../src/git/current-host';
import type { GitService } from '../../src/git/git-service';
import { createGitService } from '../../src/services/git-service-factory';
import { createRepoWatcher, type Visibility } from '../../src/services/repo-watcher';
import { runInBackground } from '../../src/utils/background';
import { readAnimations, readAutoRefresh, readTimeoutMs } from '../../src/utils/config';
import type { BranchData } from '../../src/git/types';
import { CachedTreeProvider } from '../../src/views/cached-tree-provider';
import { Sidebar } from '../../src/views/sidebar';
import { registerSidebarCommands } from '../../src/views/sidebar-commands';
import type { ServerState, SidebarMessage, SidebarView } from './protocol';
import type { SidebarLayouts } from './sidebar-layouts';
import { RowTree } from './sidebar-rows';
import { Uri, workspace, type Disposable } from './vscode';
import type { TreeHost, TreeItem, TreeView } from './vscode/tree';

const VIEW_PREFIX = 'gitGraphPlus.';

interface View { tree: RowTree; /** False when it failed. */ reread(): Promise<boolean> }

/** Git could not say what a row stands for now. */
export class ListNotReadError extends Error {}

export interface RepoSidebarOptions {
  root: string;
  repo: string;
  /** The server it is on. */
  server?: ServerState;
  layouts: SidebarLayouts;
  visibility: Visibility;
  send(message: SidebarMessage): void;
  /** Whether a graph tab will hand over the refs it reads after a change. */
  readByGraph(): boolean;
}

/** The shared sidebar views and commands for one repository. Everything here
 *  runs in the scope of the panel, whose `trees` is this. */
export class RepoSidebar implements TreeHost {
  readonly commands = new Map<string, (...args: never[]) => unknown>();
  readonly repo: string;
  private readonly views = new Map<SidebarView, View>();
  private readonly collapsed: Set<SidebarView>;
  private readonly opened: Set<string>;
  private readonly disposables: Disposable[] = [];
  private git: GitService | null = null;
  private sidebar: Sidebar | null = null;
  // As the branches view has it until it knows.
  private hasUpstream = true;

  constructor(private readonly options: RepoSidebarOptions) {
    this.repo = options.repo;
    const { collapsed, opened } = options.layouts.of(options.repo);
    this.collapsed = new Set(collapsed);
    this.opened = new Set(opened);
  }

  /** Not in the constructor: the views look this up in the scope. */
  start(): void {
    const { repo, root, visibility, readByGraph } = this.options;
    const git = this.git = createGitService(repo);
    this.sendState();
    const sidebar = this.sidebar = new Sidebar(git, repo);
    const watcher = createRepoWatcher(repo, () => { if (!readByGraph()) sidebar.scheduleRefresh(); }, { refsOnly: true, visibility, covered: readByGraph });
    watcher.enabled = readAutoRefresh();
    this.disposables.push(
      sidebar, watcher,
      workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('gitGraphPlus.timeout')) git.setDefaultTimeout(readTimeoutMs());
        if (e.affectsConfiguration('gitGraphPlus.autoRefresh')) watcher.enabled = readAutoRefresh();
        if (e.affectsConfiguration('gitGraphPlus.animations')) this.sendState();
      }),
      ...registerSidebarCommands({
        extensionUri: Uri.file(root), gitService: () => git, repoPath: () => repo,
        refreshSidebar: () => {
          // The refs the command changed are read now, not again for the watcher.
          watcher.suppress();
          sidebar.scheduleRefresh();
        },
      }),
    );
    runInBackground(sidebar.refresh(), 'sidebar refresh');
  }

  createTreeView(id: string, provider: ConstructorParameters<typeof RowTree>[0]): TreeView<unknown> {
    const view = id.slice(VIEW_PREFIX.length) as SidebarView;
    const tree = new RowTree(provider, {
      view, opened: this.opened, visible: !this.collapsed.has(view),
      send: (rows, reveal) => this.options.send({ type: 'sidebar.rows', view, rows, reveal }),
    });
    this.views.set(view, { tree, reread: async () => !(provider instanceof CachedTreeProvider) || provider.reread() });
    return tree;
  }

  setContext(key: string, value: unknown): void {
    if (key !== 'gitGraphPlus.currentBranchHasUpstream' || value === this.hasUpstream) return;
    this.hasUpstream = value === true;
    this.sendState();
  }

  refreshSoon(): void {
    this.sidebar?.scheduleRefresh();
  }

  showPanelData(data: BranchData): void {
    this.sidebar?.showPanelData(data, this.repo);
  }

  /** Open or close a row, or the whole view (`id` null). */
  async toggle(view: SidebarView, id: string | null, open: boolean): Promise<void> {
    const tree = this.views.get(view)?.tree;
    if (id !== null) {
      await tree?.setOpen(id, open);
    } else {
      if (open) this.collapsed.delete(view);
      else this.collapsed.add(view);
      tree?.setVisible(open);
    }
    await this.options.layouts.save(this.repo, { collapsed: [...this.collapsed], opened: [...this.opened] });
  }

  /** The item a row stands for as git has it now: a stash's number, which
   *  its commands use, changes when another is made or dropped.
   *  @throws {ListNotReadError} */
  async findItem(view: SidebarView, id: string): Promise<TreeItem | undefined> {
    const shown = this.views.get(view);
    this.git?.invalidateReads();
    if (!shown) return undefined;
    if (!await shown.reread()) throw new ListNotReadError();
    return shown.tree.find(id);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  private sendState(): void {
    this.options.send({ type: 'sidebar.state', repo: this.repo, host: currentRepoHost().id, server: this.options.server, hasUpstream: this.hasUpstream, collapsed: [...this.collapsed], animations: readAnimations() });
  }
}
