import * as vscode from 'vscode';
import { GitError, type GitService } from '../git/git-service';
import { isAuthFailure, stoppedAtConflict } from '../git/git-error-formatter';
import { runInBackground } from '../utils/background';
import { errorMessageOf } from '../utils/error-message';
import { logWarning } from '../utils/log';
import type { ExtensionMessage, WebviewMessage } from '../utils/message-bus';
import { showAuthFailure } from './auth-failure';
import type { ConflictView } from './conflict-view';
import type { GraphLog } from './graph-log';
import type { RefreshOptions, RefreshScope } from './refresh-queue';

/** Messages that move HEAD, in one step or several, and can put uncommitted
 *  changes back after it (`checkout --merge`, an autostash). git exits 0 even
 *  when those conflict, so the conflict is looked for after a success too; and
 *  a failure can come after a step that worked (a pull after the checkout, a
 *  hook that fails after it), so the graph is refreshed then as well. */
export const HEAD_MOVING: ReadonlySet<WebviewMessage['type']> = new Set<WebviewMessage['type']>([
  'checkout', 'createBranch', 'fastForward', 'pull', 'merge', 'rebase', 'interactiveRebase', 'dragRebase', 'dragMerge',
  'continueOperation', 'undo',
]);

/** The panel a failed message is reported in. */
export interface ErrorHost {
  readonly gitService: GitService;
  readonly repoPath: string;
  readonly conflicts: ConflictView;
  post(msg: ExtensionMessage): void;
  refreshAll(scope?: RefreshScope, options?: RefreshOptions): Promise<void>;
}

/** Git refused because the folder isn't (or is no longer) a repository. */
export function isNotGitRepo(err: unknown): boolean {
  return err instanceof GitError && /not a git repository/.test(err.stderr);
}

/** A failure in a repository the panel no longer shows: only what went
 *  wrong is told, as its conflict or missing repository isn't on screen. */
export async function reportErrorOfLeftRepo(
  err: unknown, message: WebviewMessage, ctx: Pick<ErrorHost, 'gitService' | 'repoPath'>, post: ErrorHost['post'],
): Promise<void> {
  if (err instanceof GitError && isAuthFailure(err.stderr)) {
    await showAuthFailure(ctx.gitService, ctx.repoPath, post, err, message);
    return;
  }
  post({ type: 'error', payload: { message: errorMessageOf(err), source: message.type } });
}

/** End the loading of a log that nothing else will answer, as a failed getLog does. */
export function reportFailedLog(panel: { readonly graph: Pick<GraphLog, 'answered'>; post(msg: ExtensionMessage): void }, err: unknown): void {
  panel.graph.answered();
  panel.post({ type: 'error', payload: { message: errorMessageOf(err), source: 'getLog' } });
}

/** Report a failed message handler: a non-repo, an auth failure (with a
 *  hint), a merge/rebase conflict (opens the conflict UI) or a plain error. */
export async function reportOperationError(panel: ErrorHost, err: unknown, message: WebviewMessage): Promise<void> {
  const errorMessage = errorMessageOf(err);

  // Detect non-git-repo errors early to avoid unnecessary follow-up git calls
  if (isNotGitRepo(err)) {
    panel.post({ type: 'notGitRepo' });
    return;
  }

  // Authentication failures get a hint for the remote's transport.
  if (err instanceof GitError && isAuthFailure(err.stderr)) {
    await showAuthFailure(panel.gitService, panel.repoPath, msg => panel.post(msg), err, message);
    return;
  }

  // Check if this is a merge/rebase conflict. When even that check fails
  // (a timeout, say), the original error is still the one to report.
  const opState = await panel.conflicts.show().catch((checkErr: unknown) => {
    logWarning('conflict check after a failed operation failed', checkErr);
    return null;
  });
  if (opState) {
    // Only a command that stopped at a conflict it just hit is explained by
    // the conflict UI. Any other failure while one is unresolved (a checkout
    // git refuses, a diff that can't be read, a failed abort) still shows
    // its own error, or it would vanish behind the unchanged conflict view.
    const newConflict = err instanceof GitError && stoppedAtConflict(err.stderr, err.stdout);
    if (!newConflict) {
      panel.post({ type: 'error', payload: { message: errorMessage, source: message.type } });
      if (HEAD_MOVING.has(message.type)) await panel.refreshAll();
      return;
    }
    // Focus the Source Control sidebar so the user can resolve conflicts
    runInBackground(Promise.resolve(vscode.commands.executeCommand('workbench.view.scm')), 'focusing Source Control');
    // A rebase stops with HEAD on the commit it was applying: show it.
    await panel.refreshAll('full', opState.type === 'rebase' ? { showHead: 'scroll' } : {});
  } else {
    panel.post({
      type: 'error',
      payload: { message: errorMessage, source: message.type },
    });
    if (HEAD_MOVING.has(message.type)) await panel.refreshAll();
    // A cherry-pick can stop without a conflict (nothing left to commit):
    // offer to continue or abort it.
    if (message.type === 'cherryPick') await panel.conflicts.sync();
  }
}
