import type { GitService } from '../git/git-service';
import type { LocalChangesChoice } from '../utils/modal-defaults';
import type { CheckoutOptions } from '../git/git-branches';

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
 * as with `git checkout -f`. Undefined means the tree was clean.
 */
export async function setAsideLocalChanges(
  git: Pick<GitService, 'stashSave' | 'reset'>,
  choice: LocalChangesChoice | undefined,
): Promise<void> {
  if (choice === 'stash') await git.stashSave('Auto-stash before checkout', true);
  if (choice === 'discard') await git.reset('HEAD', 'hard');
}

/**
 * Stashes local changes, true only when a new stash was actually created
 * (`git stash push` with nothing to stash succeeds without one). An operation
 * that restores the changes afterwards (fast-forward) must not pop stash@{0}
 * then, which would apply one of the user's own stashes instead.
 */
export async function stashIfDirty(
  git: Pick<GitService, 'stashSave' | 'stashTop'>,
  message: string | undefined,
  options: { includeUntracked?: boolean; keepIndex?: boolean } = {},
): Promise<boolean> {
  const before = await git.stashTop();
  await git.stashSave(message, options.includeUntracked, options.keepIndex);
  const after = await git.stashTop();
  return after !== null && after !== before;
}

/**
 * Makes `branch` current for a drag-and-drop rebase or merge, applying the
 * local-changes choice first. Already current: no checkout, so no "Checked
 * out" either; only the operation's own result is announced.
 */
export async function switchToBranch(
  git: Pick<GitService, 'stashSave' | 'reset' | 'branches' | 'checkout'>,
  branch: string,
  choice: LocalChangesChoice | undefined,
): Promise<void> {
  await setAsideLocalChanges(git, choice);
  const current = (await git.branches()).find(b => b.current)?.name;
  if (current !== branch) await git.checkout(branch, checkoutOptionsFor(choice));
}
