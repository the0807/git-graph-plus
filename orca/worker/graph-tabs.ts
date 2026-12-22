import type { MainPanel, PanelHost } from '../../src/panels/MainPanel';
import { REQUEST_MS } from '../../src/panels/panel-requests';
import { samePath } from '../../src/utils/path';
import type { OrcaWorkerApi, OrcaWorkspace } from './orca-api';
import type { Sessions } from './sessions';
import type { StringKey } from './strings';
import { ensureViewFile, LinkedViewFileError } from './view-file';
import { currentScope } from './vscode/scope';
import { findRepo } from './workspace-repo';

export const isLocal = (workspace: OrcaWorkspace) => workspace.hostId === null || workspace.hostId === 'local';

/** Opens graph tabs, and finds the one that serves a repository. */
export class GraphTabs implements PanelHost {
  /** By folder: the repository a tab being opened is to show, when it isn't
   *  the one its view file names (the sidebar followed a tab to a submodule). */
  private readonly wanted = new Map<string, { repo: string; expires: number }>();

  constructor(
    private readonly orca: OrcaWorkerApi,
    private readonly sessions: Sessions,
    private readonly fail: (key: StringKey) => Error,
  ) {}

  find(repoPath: string): MainPanel | undefined {
    const folder = currentScope()?.folder;
    const isOfFolder = (session: { scope: { folder: string } | null }) => folder !== undefined && samePath(session.scope?.folder ?? '', folder);
    const open = this.sessions.all().filter(s => s.graph).reverse();
    const showing = open.filter(s => samePath(s.graph!.repoPath, repoPath));
    return (showing.find(isOfFolder) ?? showing[0] ?? open.find(isOfFolder))?.graph ?? undefined;
  }

  showing(repoPath: string): MainPanel[] {
    return this.sessions.all().flatMap(({ graph }) => (graph && samePath(graph.repoPath, repoPath) ? [graph] : []));
  }

  open(_extensionUri: unknown, repoPath: string): void {
    const scope = currentScope();
    if (!scope) return;
    this.wanted.set(scope.folder, { repo: repoPath, expires: Date.now() + REQUEST_MS });
    this.openFolder(scope.folder).catch((err: unknown) => {
      this.wanted.delete(scope.folder);
      scope.notify('error', err instanceof Error ? err.message : String(err));
    });
  }

  /** The repository the tab opening for `folder` was asked to show, once. */
  takeWanted(folder: string): string | null {
    const wanted = this.wanted.get(folder);
    this.wanted.delete(folder);
    return wanted && wanted.expires >= Date.now() ? wanted.repo : null;
  }

  /** Open the tab of a folder open in Orca, or bring it to the front. */
  async openFolder(folder: string): Promise<void> {
    const { workspaces } = await this.orca.host.call('workspace.list');
    const workspace = workspaces.find(w => isLocal(w) && samePath(w.path, folder));
    if (!workspace) throw this.fail('noWorkspace');
    await this.openWorkspace(workspace);
  }

  async openWorkspace(workspace: OrcaWorkspace): Promise<void> {
    const repo = await findRepo(workspace.path);
    if (!repo) throw this.fail('notARepository');
    const path = await ensureViewFile(workspace.path, repo).catch((err: unknown) => {
      throw err instanceof LinkedViewFileError ? this.fail('viewFileIsLink') : err;
    });
    await this.orca.host.call('editor.open', { workspaceId: workspace.id, path });
  }
}
