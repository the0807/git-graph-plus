import { AsyncLocalStorage } from 'async_hooks';
import { localRepoHost } from '../../../src/git/local-repo-host';
import type { RepoHost } from '../../../src/git/repo-host';
import type { FrameTask } from '../protocol';
import type { EventEmitter } from './events';
import type { TreeHost } from './tree';
import type { ColorThemeKind } from './types';

/** What `vscode` holds once per window, but Orca once per graph tab. */
export interface PanelScope {
  /** The workspace folder the tab was opened for. */
  readonly folder: string;
  /** The machine that folder is on. */
  readonly host: RepoHost;
  themeKind: ColorThemeKind;
  readonly themeChanged: EventEmitter<unknown>;
  notify(level: 'info' | 'warning' | 'error', message: string): void;
  /** See FrameTasks.run. */
  runTask(task: FrameTask): Promise<string | null>;
  /** Set for the sidebar panel. */
  readonly trees?: TreeHost;
}

const scopes = new AsyncLocalStorage<PanelScope>();

const hosts = new AsyncLocalStorage<RepoHost>();

/** Run `fn`, and everything it starts, about folders on `host`. */
export const runOnHost = <T>(host: RepoHost, fn: () => T): T => hosts.run(host, fn);

/** The machine the running code is about: this one, unless told. */
export const currentHost = (): RepoHost => hosts.getStore() ?? localRepoHost;

/** Run `fn`, and everything it starts, as the code of one tab. */
export const runInScope = <T>(scope: PanelScope, fn: () => T): T => scopes.run(scope, () => runOnHost(scope.host, fn));

/** The tab whose code is running; undefined outside one (a command). */
export const currentScope = (): PanelScope | undefined => scopes.getStore();
