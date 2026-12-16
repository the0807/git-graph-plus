import { t } from '../i18n/index.svelte';
import { branchStore } from '../stores/branches.svelte';
import { validateGitRefName } from './git-ref';

/**
 * Why `name` can't be a new local branch, as text to show, or null when it
 * can. An empty name is not an error: the submit button just stays disabled.
 */
export function newBranchNameError(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  if (branchStore.localBranches.some(b => b.name === trimmed)) return t('createBranch.branchExists', { name: trimmed });
  if (branchStore.tags.some(tag => tag.name === trimmed)) return t('createBranch.tagConflict', { name: trimmed });
  const refError = validateGitRefName(trimmed);
  return refError ? t(refError) : null;
}
