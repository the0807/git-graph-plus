import { t } from '../i18n/index.svelte';
import { branchStore } from '../stores/branches.svelte';
import { validateGitRefName } from './git-ref';

/**
 * Why `name` can't be a new local branch, as text to show, or null when it
 * can. An empty name is not an error: the submit button just stays disabled.
 * `renaming` is the branch being renamed, which doesn't stand in the way.
 */
export function newBranchNameError(name: string, renaming?: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const others = branchStore.localBranches.filter(b => b.name !== renaming);
  // Case-insensitive: on macOS and Windows `Main` is the same ref file as `main`.
  const lower = trimmed.toLowerCase();
  const same = others.find(b => b.name.toLowerCase() === lower);
  if (same) return t('createBranch.branchExists', { name: same.name });
  // `a` and `a/b` can't both exist: one ref would be a folder of the other.
  const nested = others.find(b => {
    const other = b.name.toLowerCase();
    return other.startsWith(`${lower}/`) || lower.startsWith(`${other}/`);
  });
  if (nested) return t('createBranch.pathConflict', { name: nested.name });
  if (branchStore.tags.some(tag => tag.name === trimmed)) return t('createBranch.tagConflict', { name: trimmed });
  const refError = validateGitRefName(trimmed);
  return refError ? t(refError) : null;
}
