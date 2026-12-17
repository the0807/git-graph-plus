import { t } from '../i18n/index.svelte';
import { validateGitRefName } from './git-ref';

/**
 * Why `name` can't be a new remote, as text to show, or null when it can.
 * An empty name is not an error: the add button just stays disabled. git
 * checks a remote name as a ref component, so the ref rules apply.
 */
export function newRemoteNameError(name: string, remotes: readonly { name: string }[]): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  if (remotes.some(r => r.name === trimmed)) return t('manageRemotes.nameTaken', { name: trimmed });
  const refError = validateGitRefName(trimmed);
  return refError ? t(refError) : null;
}
