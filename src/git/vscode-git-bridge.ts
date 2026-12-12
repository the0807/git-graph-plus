import * as vscode from 'vscode';
import { samePath } from '../utils/path';
import { scmStateSignature, type ScmStateLike } from '../services/file-watcher-helpers';

/**
 * Minimal shape of the built-in `vscode.git` extension API that we use here.
 * The full type definition lives in vscode.git's `git.d.ts`; declaring only
 * the bits we touch keeps us decoupled from version drift.
 */
interface GitRepositoryState extends ScmStateLike {
  onDidChange: vscode.Event<void>;
}

interface GitRepository {
  rootUri: vscode.Uri;
  state?: GitRepositoryState;
  fetch(options?: { remote?: string; ref?: string; all?: boolean; prune?: boolean; depth?: number }): Promise<void>;
}

interface GitApi {
  repositories: GitRepository[];
  onDidOpenRepository?: vscode.Event<GitRepository>;
}

interface GitExtension {
  getAPI(version: 1): GitApi;
}

async function getGitApi(): Promise<GitApi | null> {
  const ext = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!ext) return null;
  if (!ext.isActive) {
    try { await ext.activate(); } catch { return null; }
  }
  try { return ext.exports.getAPI(1); } catch { return null; }
}

/**
 * Run a fetch through the built-in `vscode.git` extension so its GIT_ASKPASS
 * pipeline (the same flow used by the SCM panel) gets invoked. Once the user
 * supplies credentials they are cached by the OS credential helper, allowing
 * the caller's subsequent spawn-based git command to succeed.
 *
 * Returns `true` if the fetch ran successfully (auth was either already valid
 * or the user just supplied it). Returns `false` if no matching repository
 * exists in the git extension's view of the workspace.
 *
 * Note: a thrown error from the inner fetch (e.g., the user cancelled the
 * prompt) propagates to the caller as-is so they can surface a sensible
 * message.
 */
export async function triggerVSCodeGitAuth(repoPath: string, remote?: string): Promise<boolean> {
  const api = await getGitApi();
  if (!api) return false;
  const repo = api.repositories.find(r => samePath(r.rootUri.fsPath, repoPath));
  if (!repo) return false;
  await repo.fetch({ remote, prune: false });
  return true;
}

/**
 * Call `onChange` whenever the built-in git extension's Source Control change
 * list for `repoPath` changes (a file added, removed, staged, ...). Waits for
 * the repository to open if the extension hasn't opened it yet. Without the
 * built-in extension (or with `git.enabled` off) this is a no-op, and the
 * caller's filesystem watchers stay the only source.
 */
export function watchBuiltinGitStatus(repoPath: string, onChange: () => void): vscode.Disposable {
  let disposed = false;
  let attached = false;
  const subs: vscode.Disposable[] = [];
  const attach = (repo: GitRepository) => {
    const state = repo.state;
    if (disposed || attached || !state || !samePath(repo.rootUri.fsPath, repoPath)) return;
    attached = true;
    // The current list is the baseline: the panel's own initial load already
    // reflects it, so only a later difference is news.
    let last = scmStateSignature(state);
    subs.push(state.onDidChange(() => {
      const next = scmStateSignature(state);
      if (next === last) return;
      last = next;
      onChange();
    }));
  };
  getGitApi().then(api => {
    if (!api || disposed) return;
    api.repositories.forEach(attach);
    if (!attached && api.onDidOpenRepository) subs.push(api.onDidOpenRepository(attach));
  }).catch(() => { /* git API unavailable */ });
  return {
    dispose() {
      disposed = true;
      subs.forEach(s => s.dispose());
      subs.length = 0;
    },
  };
}
