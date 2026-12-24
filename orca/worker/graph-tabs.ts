import { currentRepoHost } from '../../src/git/current-host';
import type { MainPanel, PanelHost } from '../../src/panels/MainPanel';
import { REQUEST_MS } from '../../src/panels/panel-requests';
import { samePath } from '../../src/utils/path';
import type { OrcaWorkerApi } from './orca-api';
import { isLocal, samePlace, type Place } from './place';
import type { OnPlace } from './server-problem';
import type { Sessions } from './sessions';
import type { StringKey } from './strings';
import { ensureViewFile, LinkedViewFileError } from './view-file';
import { currentScope, type PanelScope } from './vscode/scope';
import { inEditor, type Workspace, type Workspaces } from './workspaces';
import { findRepo } from './workspace-repo';

export const placeOfScope = ({ host, folder }: Pick<PanelScope, 'host' | 'folder'>): Place => ({ host: host.id, folder });

export interface GraphTabsOptions {
  orca: Pick<OrcaWorkerApi, 'host'>;
  sessions: Sessions;
  workspaces: Workspaces;
  onPlace: OnPlace;
  fail(key: StringKey): Error;
}

/** Opens graph tabs, and finds the one that serves a repository. */
export class GraphTabs implements PanelHost {
  /** The repositories tabs being opened are to show, when it isn't the one
   *  the view file names (the sidebar followed a tab to a submodule). */
  private wanted: { place: Place; repo: string; expires: number }[] = [];

  constructor(private readonly options: GraphTabsOptions) {}

  find(repoPath: string): MainPanel | undefined {
    const scope = currentScope();
    const place = scope && placeOfScope(scope);
    const isOfFolder = (session: { scope: PanelScope | null }) => place !== undefined && session.scope !== null && samePlace(placeOfScope(session.scope), place);
    const open = this.openHere().reverse();
    const showing = open.filter(s => samePath(s.graph!.repoPath, repoPath));
    return (showing.find(isOfFolder) ?? showing[0] ?? open.find(isOfFolder))?.graph ?? undefined;
  }

  showing(repoPath: string): MainPanel[] {
    return this.openHere().flatMap(({ graph }) => (graph && samePath(graph.repoPath, repoPath) ? [graph] : []));
  }

  /** Whether one of them reads the refs after a change: out of view, one on a
   *  server doesn't look for changes. */
  readsChangesOf(repoPath: string): boolean {
    return this.openHere().some(({ graph, scope, visibility }) =>
      graph && scope && samePath(graph.repoPath, repoPath) && (isLocal(placeOfScope(scope)) || visibility.visible));
  }

  open(_extensionUri: unknown, repoPath: string): void {
    const scope = currentScope();
    if (!scope) return;
    const place = placeOfScope(scope);
    this.takeWanted(place);
    this.wanted.push({ place, repo: repoPath, expires: Date.now() + REQUEST_MS });
    this.openFolder(place).catch((err: unknown) => {
      this.takeWanted(place);
      scope.notify('error', err instanceof Error ? err.message : String(err));
    });
  }

  /** The repository the tab opening for `place` was asked to show, once. */
  takeWanted(place: Place): string | null {
    const wanted = this.wanted.find(w => samePlace(w.place, place));
    this.wanted = this.wanted.filter(w => w !== wanted);
    return wanted && wanted.expires >= Date.now() ? wanted.repo : null;
  }

  /** Open the tab of a folder open in Orca, or bring it to the front. */
  async openFolder(place: Place): Promise<void> {
    const workspace = await this.options.workspaces.toOpen(place);
    if (!workspace) throw this.options.fail('noWorkspace');
    await this.openWorkspace(workspace, place);
  }

  async openWorkspace(workspace: Workspace, place: Place): Promise<void> {
    const { orca, onPlace, fail } = this.options;
    const { folder } = place;
    const path = await onPlace(place, async () => {
      const repo = await findRepo(folder);
      if (!repo) throw fail('notARepository');
      return ensureViewFile(folder, repo).catch((err: unknown) => {
        throw err instanceof LinkedViewFileError ? fail('viewFileIsLink') : err;
      });
    });
    await orca.host.call('editor.open', inEditor(workspace, path));
  }

  /** The graph tabs with repositories on the machine the code runs for. */
  private openHere() {
    const { id } = currentRepoHost();
    return this.options.sessions.all().filter(({ graph, scope }) => graph && scope?.host.id === id);
  }
}
