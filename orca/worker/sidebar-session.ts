import { runInBackground } from '../../src/utils/background';
import { errorMessageOf } from '../../src/utils/error-message';
import type { BranchData } from '../../src/git/types';
import type { RepoHost } from '../../src/git/repo-host';
import type { WorkerChannel } from './channel';
import { FrameTasks } from './frame-tasks';
import type { SidebarView } from './protocol';
import { ListNotReadError, RepoSidebar, type RepoSidebarOptions } from './repo-sidebar';
import type { TabSession } from './sessions';
import { ColorThemeKind, EventEmitter } from './vscode';
import { runInScope, type PanelScope } from './vscode/scope';
import type { TreeItem } from './vscode/tree';

export interface SidebarSessionOptions extends Pick<RepoSidebarOptions, 'root' | 'layouts'> {
  /** The workspace folder in view. */
  folder: string;
  /** The machine it is on. */
  host: RepoHost;
  notify: PanelScope['notify'];
  readByGraph(repo: string): boolean;
  itemGone(): string;
  notRead(): string;
  /** Called before a command, which may be for a graph tab. */
  endClosedTabs(): Promise<void>;
}

/** The sidebar panel's connection to the views of the repository it shows. */
export class SidebarSession implements TabSession {
  posted = 0;
  readonly graph = null;
  readonly tasks: FrameTasks;
  readonly folder: string;
  private shown: { views: RepoSidebar; scope: PanelScope } | null = null;
  private disposed = false;

  constructor(
    readonly id: string, readonly tab: string, private readonly channel: WorkerChannel,
    private readonly options: SidebarSessionOptions, private readonly onDispose: () => void,
  ) {
    this.folder = options.folder;
    this.tasks = new FrameTasks(message => channel.send(message));
  }

  get repo(): string | null { return this.shown?.views.repo ?? null; }

  get scope(): PanelScope | null { return this.shown?.scope ?? null; }

  showRepo(repo: string): void {
    if (this.disposed) return;
    this.shown?.views.dispose();
    const { root, layouts, folder, host, notify, readByGraph } = this.options;
    const views = new RepoSidebar({
      root, repo, layouts,
      send: message => { if (this.shown?.views === views) this.channel.send(message); },
      readByGraph: () => readByGraph(repo),
    });
    const scope: PanelScope = {
      folder, host, notify, trees: views,
      // The sidebar's code doesn't ask for the theme.
      themeKind: ColorThemeKind.Dark, themeChanged: new EventEmitter(),
      runTask: task => this.tasks.run(task),
    };
    this.shown = { views, scope };
    runInScope(scope, () => views.start());
  }

  showNoRepo(message: string): void {
    this.channel.send({ type: 'sidebar.state', repo: null, message, hasUpstream: true, collapsed: [] });
  }

  /** What a graph tab of the same repository has just read. */
  showPanelData(data: BranchData): void {
    // In this panel's scope, not the graph tab's.
    this.inScope(views => views.showPanelData(data));
  }

  toggle(view: SidebarView, id: string | null, open: boolean): Promise<void> {
    return this.inScope(views => views.toggle(view, id, open)) ?? Promise.resolve();
  }

  run(command: string, view: SidebarView, id: string | null): void {
    const commands = this.shown?.views.commands;
    if (!commands?.has(command)) throw new Error(`${command} is not a command of the sidebar`);
    this.start(view, id, item => [command, item]);
  }

  click(view: SidebarView, id: string): void {
    this.start(view, id, item => (item?.command ? [item.command.command, ...item.command.arguments ?? []] : null));
  }

  /** The panel sends its requests one by one, not as the webview's messages. */
  receive(): boolean { return false; }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.tasks.dispose();
    this.shown?.views.dispose();
    this.shown = null;
    this.onDispose();
  }

  /** Run a command on the row as it is now. In the background: it may ask
   *  something, and the panel has to be free to answer. */
  private start(view: SidebarView, id: string | null, pick: (item: TreeItem | undefined) => [string, ...unknown[]] | null): void {
    const work = this.inScope(async views => {
      const [item] = await Promise.all([id === null ? undefined : views.findItem(view, id), this.options.endClosedTabs()]);
      if (id !== null && !item) {
        this.options.notify('warning', this.options.itemGone());
        return;
      }
      const [name, ...args] = pick(item) ?? [];
      const command = name === undefined ? undefined : views.commands.get(name);
      await (command as ((...args: unknown[]) => unknown) | undefined)?.(...args);
    });
    runInBackground(work?.catch((err: unknown) => this.options.notify(
      'error', err instanceof ListNotReadError ? this.options.notRead() : errorMessageOf(err),
    )), 'sidebar command');
  }

  private inScope<T>(fn: (views: RepoSidebar) => T): T | undefined {
    const { shown } = this;
    return shown ? runInScope(shown.scope, () => fn(shown.views)) : undefined;
  }
}
