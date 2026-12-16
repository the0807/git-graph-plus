import type { GitService } from '../git/git-service';
import type { LocalChangesChoice } from '../utils/modal-defaults';

/**
 * The `git checkout` flags for a local-changes choice: `keep` carries the
 * changes over (--merge), `discard` overwrites them (--force; untracked files
 * are cleaned first by setAsideLocalChanges). `stash` needs no flag, since
 * the tree is already clean by then.
 */
export function checkoutOptionsFor(choice: LocalChangesChoice | undefined): { force?: boolean; merge?: boolean } {
  if (choice === 'keep') return { merge: true };
  if (choice === 'discard') return { force: true };
  return {};
}

/**
 * Applies the local-changes choice made before switching the working tree:
 * stashes them with untracked files (they stay in the stash), or cleans
 * untracked files before a forced checkout discards the rest. Undefined
 * means the tree was clean.
 */
export async function setAsideLocalChanges(
  git: Pick<GitService, 'stashSave' | 'clean'>,
  choice: LocalChangesChoice | undefined,
): Promise<void> {
  if (choice === 'stash') await git.stashSave('Auto-stash before checkout', true);
  if (choice === 'discard') await git.clean();
}

/**
 * Stashes local changes for an operation that restores them afterwards (pull,
 * fast-forward). True only when a new stash was actually created: if there was
 * nothing to stash, popping stash@{0} afterwards would apply one of the user's
 * own stashes instead.
 */
export async function stashForRestore(
  git: Pick<GitService, 'stashSave' | 'stashTop'>,
  message: string,
  includeUntracked: boolean,
): Promise<boolean> {
  const before = await git.stashTop();
  await git.stashSave(message, includeUntracked);
  const after = await git.stashTop();
  return after !== null && after !== before;
}
