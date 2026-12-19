import { t } from '../i18n/index.svelte';
import type { FlowInitOptions } from '../types';
import { validateGitRefName } from './git-ref';

/**
 * Why git-flow would refuse these names, as text to show, or null. The
 * branches may already exist, so only their form is checked; a prefix is
 * checked as the start of a name (`feature/` + something). Empty branch
 * names are left to the disabled button.
 */
export function flowInitNamesError({ branches, prefixes, versionTagPrefix }: Omit<FlowInitOptions, 'workflow'>): string | null {
  const refs = [
    ...Object.values(branches),
    ...[...Object.values(prefixes), versionTagPrefix].filter(Boolean).map(p => `${p}x`),
  ].filter(Boolean);
  for (const ref of refs) {
    const error = validateGitRefName(ref);
    if (error) return t(error);
  }
  return null;
}
