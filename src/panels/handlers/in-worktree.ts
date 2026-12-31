import * as vscode from 'vscode';
import { GitError, RefusedError, type GitService } from '../../git/git-service';
import { cannotFastForward } from '../../git/git-error-formatter';
import { hostActions } from '../../host/host-actions';
import { runInBackground } from '../../utils/background';
import { errorMessageOf } from '../../utils/error-message';
import { t } from '../../utils/l10n';

/** Offer to open the worktree at `path`, where the user can go on. */
async function offerToOpen(message: string, path: string): Promise<void> {
  const open = t('worktreeOpen');
  if (await vscode.window.showWarningMessage(message, open) === open) await hostActions().openWorktree(path);
}

/**
 * Fast-forward `branch` in the worktree that has it: git moves no branch under
 * the files of a worktree, so its own git has to. Only a fast-forward, as a
 * merge or rebase could stop at a conflict in a folder nobody looks at. git
 * leaves all as it is when a file changed there is in the way.
 */
export async function fastForwardInWorktree(
  branch: string,
  { path, gitService }: { path: string; gitService: GitService },
  run: (git: GitService) => Promise<unknown>,
): Promise<void> {
  try {
    await run(gitService);
  } catch (err) {
    if (!(err instanceof GitError) || !cannotFastForward(err.stderr)) throw err;
    const refused = new RefusedError('worktree-diverged', branch);
    runInBackground(offerToOpen(errorMessageOf(refused), path), 'offering to open a worktree');
    throw refused;
  }
}
