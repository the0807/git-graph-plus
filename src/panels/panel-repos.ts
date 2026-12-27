import * as vscode from 'vscode';
import { RepoDiscoveryService, type RepoInfo } from '../services/repo-discovery';
import { getBuiltinGitApi } from '../services/vscode-git-bridge';
import { runInBackground } from '../utils/background';
import { canonicalFsPath } from '../utils/fs-path';
import { logWarning } from '../utils/log';
import type { ExtensionMessage } from '../utils/message-bus';
import { samePath } from '../utils/path';
import { withRepo } from '../utils/repo-list';

export interface ReposHost {
  repoPath: string;
  readonly repoToken: number;
  readonly disposed: boolean;
  post(msg: ExtensionMessage): void;
  swapRepo(newPath: string): void;
  refreshAll(): Promise<void>;
}

/**
 * Use VS Code's built-in Git extension as an authoritative source for repos
 * already discovered by the editor. The filesystem scanner is still
 * useful as a fallback/supplement, but it intentionally has depth/ignore
 * limits and can miss repos that VS Code's SCM view already knows about.
 */
async function vsCodeRepoPaths(): Promise<string[]> {
  const api = await getBuiltinGitApi();
  return (api?.repositories ?? [])
    .map(repo => repo.rootUri?.fsPath)
    .filter((repoPath): repoPath is string => typeof repoPath === 'string' && repoPath.length > 0);
}

/** The repositories the panel's dropdown offers. */
export class PanelRepos {
  known: RepoInfo[] = [];
  private pending: Promise<void> | null = null;
  private forceQueued = false;

  constructor(private readonly host: ReposHost) {}

  /** Post the known repositories, the one on screen added when the scan missed it. */
  postWithActive(): void {
    this.known = withRepo(this.known, this.host.repoPath);
    this.host.post({ type: 'repoList', payload: { repos: this.known, active: this.host.repoPath } });
  }

  send(forceDiscovery = false): Promise<void> {
    // Deduplicate concurrent calls
    if (this.pending) {
      if (!forceDiscovery) {
        return this.pending;
      }
      this.forceQueued = true;
      return this.pending.then(() => {
        if (!this.forceQueued) return;
        this.forceQueued = false;
        return this.send(true);
      });
    }

    this.pending = this.discover(forceDiscovery).finally(() => { this.pending = null; });
    return this.pending;
  }

  private async discover(forceDiscovery = false): Promise<void> {
    const repoGeneration = this.host.repoToken;
    try {
      if (forceDiscovery) {
        RepoDiscoveryService.clearCache();
      }
      const workspacePaths = new Set<string>();
      for (const f of vscode.workspace.workspaceFolders ?? []) {
        workspacePaths.add(f.uri.fsPath);
      }
      for (const repoPath of await vsCodeRepoPaths()) {
        workspacePaths.add(repoPath);
      }
      workspacePaths.add(this.host.repoPath);
      const discovered = await RepoDiscoveryService.discoverRepos([...workspacePaths]);
      // Closed meanwhile: a swap would start a watcher nothing disposes of.
      if (this.host.disposed) return;
      // One path format for the list and the active repo, or the membership
      // check below and the webview's dropdown lookup fall back to repos[0].
      let repos = discovered.map(r => ({ ...r, path: canonicalFsPath(r.path) }));
      // A switch during the scan (the Source Control view picked a repo the
      // scan doesn't reach) stands: keep its repo in the list, don't swap away.
      const switched = this.host.repoToken !== repoGeneration;
      if (switched) repos = withRepo(repos, this.host.repoPath);
      this.known = repos;

      let active = canonicalFsPath(this.host.repoPath);
      this.host.repoPath = active;
      if (!switched && repos.length > 0 && !repos.some(r => samePath(r.path, active))) {
        // Current path is not a repo, switch to the first discovered one
        active = repos[0].path;
        this.host.swapRepo(active);

        // Full refresh of the graph
        runInBackground(this.host.refreshAll(), 'refresh');
      }

      this.host.post({
        type: 'repoList',
        payload: { repos, active },
      });
    } catch (err) {
      // The dropdown keeps the last list it had; say why it didn't update.
      logWarning('listing the repositories failed', err);
      // The toolbar shows nothing of the repository before the first one.
      if (this.known.length === 0) this.postWithActive();
    }
  }
}
