import * as vscode from 'vscode';
import { findCurrentBranch } from '../git/branch-kind';
import type { GitService } from '../git/git-service';
import type { LocalChangesChoice } from '../utils/modal-defaults';
import type { CheckoutOptions } from '../git/git-branches';
import { t } from '../utils/l10n';
import { logWarning } from '../utils/log';

/**
 * The `git checkout` flags for a local-changes choice: `keep` carries the
 * changes over (--merge), `discard` overwrites them (--force, which like git
 * keeps untracked files unless the target has a file at the same path).
 * `stash` needs no flag, since the tree is already clean by then.
 */
export function checkoutOptionsFor(choice: LocalChangesChoice | undefined): CheckoutOptions {
  if (choice === 'keep') return { merge: true };
  if (choice === 'discard') return { force: true };
  return {};
}

/**
 * Applies the local-changes choice made before switching the working tree:
 * `stash` stashes them with untracked files (they stay in the stash);
 * `discard` drops the changes to tracked files (`reset --hard`), so it holds
 * even when no checkout follows (already on the branch). Untracked files stay,
 * as with `git checkout -f`. Undefined means the tree was clean. Returns
 * the stash's commit when one was made.
 */
export async function setAsideLocalChanges(
  git: Pick<GitService, 'stashSave' | 'stashTop' | 'reset'>,
  choice: LocalChangesChoice | undefined,
): Promise<string | null> {
  if (choice === 'discard') await git.reset('HEAD', 'hard');
  return choice === 'stash' ? stashIfDirty(git, 'Auto-stash before checkout', { includeUntracked: true }) : null;
}

/**
 * Applies the local-changes choice, then runs `checkout`. When that fails,
 * changes stashed for it are put back: nothing was switched, so they would
 * otherwise be gone from the working tree behind a plain checkout error.
 */
export async function checkoutWithLocalChanges(
  git: Pick<GitService, 'stashSave' | 'stashTop' | 'stashPop' | 'reset'>,
  choice: LocalChangesChoice | undefined,
  checkout: () => Promise<void>,
): Promise<void> {
  const stashed = await setAsideLocalChanges(git, choice);
  try {
    await checkout();
  } catch (err) {
    if (stashed) {
      await git.stashPop(stashed).catch((popErr: unknown) => {
        logWarning('restoring the stashed changes after a failed checkout failed', popErr);
        void vscode.window.showWarningMessage(t('changesStashed'));
      });
    }
    throw err;
  }
}

/**
 * Stashes local changes and returns the new stash's commit, or null when none
 * was created (`git stash push` with nothing to stash succeeds without one).
 * An operation that restores the changes afterwards (fast-forward) pops that
 * commit's stash, never one of the user's own.
 */
export async function stashIfDirty(
  git: Pick<GitService, 'stashSave' | 'stashTop'>,
  message: string | undefined,
  options: { includeUntracked?: boolean; keepIndex?: boolean } = {},
): Promise<string | null> {
  const before = await git.stashTop();
  await git.stashSave(message, options.includeUntracked, options.keepIndex);
  const after = await git.stashTop();
  return after !== before ? after : null;
}

/**
 * Makes `branch` current for a drag-and-drop rebase or merge, applying the
 * local-changes choice first. Already current: no checkout, so no "Checked
 * out" either; only the operation's own result is announced.
 */
export async function switchToBranch(
  git: Pick<GitService, 'stashSave' | 'stashTop' | 'stashPop' | 'reset' | 'branches' | 'checkout'>,
  branch: string,
  choice: LocalChangesChoice | undefined,
): Promise<void> {
  await checkoutWithLocalChanges(git, choice, async () => {
    const current = findCurrentBranch(await git.branches())?.name;
    if (current !== branch) await git.checkout(branch, checkoutOptionsFor(choice));
  });
}
