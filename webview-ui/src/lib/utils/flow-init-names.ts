import { FLOW_WORKFLOWS } from '../../../../src/git/flow-workflows';
import { mainRemote } from '../../../../src/git/upstream-ref';
import { t } from '../i18n/index.svelte';
import { branchStore } from '../stores/branches.svelte';
import type { FlowBranchRole, FlowInitOptions, FlowWorkflow } from '../types';
import { validateGitRefName } from './git-ref';

const isLocal = (name: string) => branchStore.localBranches.some(b => b.name === name);

/** The branch names to start with: the preset's, but `master` for the branch
 *  the repository has already when that is what it has instead. */
export function flowInitBranches(workflow: FlowWorkflow): FlowInitOptions['branches'] {
  const { branches, source } = FLOW_WORKFLOWS[workflow];
  return Object.fromEntries(branches.map(({ role, name }) =>
    [role, role === source && !isLocal(name) && isLocal('master') ? 'master' : name]));
}

/** What initializing creates the branch of `role` from, as GitFlow.init does,
 *  or null when there is nothing to create. */
export function flowInitStartPoint({ workflow, branches }: FlowInitOptions, role: FlowBranchRole): string | null {
  const name = branches[role];
  const source = branches[FLOW_WORKFLOWS[workflow].source];
  if (!name || !source || name === source || isLocal(name)) return null;
  const remote = `${mainRemote(branchStore.remotes.map(r => r.name)) ?? 'origin'}/${name}`;
  return branchStore.remoteBranches.some(b => b.name === remote) ? remote : source;
}

/**
 * Why these names can't be used, as text to show, or null. The branches may
 * already exist, and the source one must; a prefix is checked as the start of
 * a name (`feature/` + something). Empty branch names are left to the disabled
 * button.
 */
export function flowInitNamesError({ workflow, branches, prefixes, versionTagPrefix }: FlowInitOptions): string | null {
  const names = Object.values(branches).filter(Boolean);
  const starts = [...Object.values(prefixes), versionTagPrefix].filter(Boolean).map(p => `${p}x`);
  for (const ref of [...names, ...starts]) {
    const error = validateGitRefName(ref);
    if (error) return t(error);
  }
  if (new Set(names).size < names.length) return t('flow.init.sameBranches');
  const source = branches[FLOW_WORKFLOWS[workflow].source];
  if (source && !isLocal(source)) return t('flow.init.noSource', { branch: source });
  return null;
}
