import { t } from '../i18n/index.svelte';
import { validateGitRefName } from './git-ref';

export interface FlowInitNames {
  productionBranch: string;
  developBranch: string;
  featurePrefix: string;
  releasePrefix: string;
  hotfixPrefix: string;
  versionTagPrefix: string;
}

/**
 * Why git-flow would refuse these names, as text to show, or null. The two
 * branches may already exist, so only their form is checked; a prefix is
 * checked as the start of a name (`feature/` + something). Empty branch
 * names are left to the disabled button.
 */
export function flowInitNamesError(names: FlowInitNames): string | null {
  const refs = [
    names.productionBranch.trim(),
    names.developBranch.trim(),
    ...[names.featurePrefix, names.releasePrefix, names.hotfixPrefix, names.versionTagPrefix]
      .map(p => p.trim())
      .filter(Boolean)
      .map(p => `${p}x`),
  ].filter(Boolean);
  for (const ref of refs) {
    const error = validateGitRefName(ref);
    if (error) return t(error);
  }
  return null;
}
