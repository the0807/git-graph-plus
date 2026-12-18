import { t } from '../i18n/index.svelte';
import { branchStore } from '../stores/branches.svelte';
import { validateGitRefName } from './git-ref';

/**
 * The existing ref `name` would clash with, among `others` of the same kind:
 * one with the same name but for case (on macOS and Windows `Main` is the
 * same ref file as `main`), or one nested with it (`a` and `a/b` can't both
 * exist: one ref would be a folder of the other).
 */
export function refNameClash(name: string, others: readonly string[]): { kind: 'same' | 'nested'; name: string } | null {
  const lower = name.toLowerCase();
  const same = others.find(o => o.toLowerCase() === lower);
  if (same !== undefined) return { kind: 'same', name: same };
  const nested = others.find(o => {
    const other = o.toLowerCase();
    return other.startsWith(`${lower}/`) || lower.startsWith(`${other}/`);
  });
  return nested !== undefined ? { kind: 'nested', name: nested } : null;
}

/**
 * Why `name` can't be a new local branch, as text to show, or null when it
 * can. An empty name is not an error: the submit button just stays disabled.
 * `renaming` is the branch being renamed, which doesn't stand in the way.
 */
export function newBranchNameError(name: string, renaming?: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const clash = refNameClash(trimmed, branchStore.localBranches.filter(b => b.name !== renaming).map(b => b.name));
  if (clash) return t(clash.kind === 'same' ? 'createBranch.branchExists' : 'createBranch.pathConflict', { name: clash.name });
  if (branchStore.tags.some(tag => tag.name === trimmed)) return t('createBranch.tagConflict', { name: trimmed });
  const refError = validateGitRefName(trimmed);
  return refError ? t(refError) : null;
}

/**
 * Why `name` can't be a new tag, as text to show, or null when it can. A
 * local branch of the same name is refused too, as a branch named like a
 * tag is: either would make the name an ambiguous ref.
 */
export function newTagNameError(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const clash = refNameClash(trimmed, branchStore.tags.map(tag => tag.name));
  if (clash) return t(clash.kind === 'same' ? 'createTag.tagExists' : 'createTag.pathConflict', { name: clash.name });
  if (branchStore.localBranches.some(b => b.name === trimmed)) return t('createTag.branchConflict', { name: trimmed });
  const refError = validateGitRefName(trimmed);
  return refError ? t(refError) : null;
}
