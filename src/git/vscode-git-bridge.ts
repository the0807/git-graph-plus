import * as vscode from 'vscode';
import { samePath } from '../utils/path';
import { logWarning } from '../utils/log';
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
  ui: { selected: boolean; onDidChange: vscode.Event<void> };
  fetch(options?: { remote?: string; ref?: string; all?: boolean; prune?: boolean; depth?: number }): Promise<void>;
}

export interface GitApi {
  /** The git binary the extension resolved (it honors `git.path`), and the
   *  environment it runs git with (askpass, so authentication prompts work). */
  git: { path?: string; env?: Record<string, string> };
  repositories: GitRepository[];
  onDidOpenRepository: vscode.Event<GitRepository>;
  onDidCloseRepository?: vscode.Event<GitRepository>;
  getRepository(uri: vscode.Uri): GitRepository | null;
}

interface GitExtension {
  getAPI(version: 1): GitApi;
}

/**
 * The built-in `vscode.git` extension's API, activating it if needed. Null
 * when the extension is disabled, failed to activate or `git.enabled` is off:
 * every caller then falls back to its own behavior.
 */
export async function getBuiltinGitApi(): Promise<GitApi | null> {
  const ext = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!ext) return null;
  try {
    const exports = ext.isActive ? ext.exports : await ext.activate();
    return exports.getAPI(1);
  } catch (err) {
    logWarning('built-in git extension API unavailable', err);
    return null;
  }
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
  const api = await getBuiltinGitApi();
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
  getBuiltinGitApi().then(api => {
    if (!api || disposed) return;
    api.repositories.forEach(attach);
    if (!attached) subs.push(api.onDidOpenRepository(attach));
  }).catch((err: unknown) => logWarning('watching the built-in git status failed', err));
  return {
    dispose() {
      disposed = true;
      subs.forEach(s => s.dispose());
      subs.length = 0;
    },
  };
}
