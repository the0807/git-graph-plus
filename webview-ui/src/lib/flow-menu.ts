import type { MenuAction } from '../components/common/ContextMenu.svelte';
import { finishableFlowType, FLOW_WORKFLOWS, flowTypesFrom, flowTypesOf, flowWorkflowOf } from '../../../src/git/flow-workflows';
import { flowStartTitle, flowTypeName } from './flow-text';
import { t } from './i18n/index.svelte';
import { flowStore } from './stores/flow.svelte';
import { modalStore } from './stores/modals.svelte';
import type { FlowBranches, FlowConfig, Ref } from './types';

/** Starting `types` and finishing `branches`, one submenu each. The toolbar
 *  and the commit menu both show this, so the two read the same. */
function flowMenu(config: FlowConfig, types: readonly string[], branches: readonly string[]): MenuAction[] {
  const workflow = flowWorkflowOf(config);
  const flow = workflow ? FLOW_WORKFLOWS[workflow].title : t('flow.group');
  const noop = () => {};
  const start = (type: string, label: string): MenuAction => ({ label, action: () => modalStore.openFlowStart(type) });
  const finish = branches.flatMap((branch): MenuAction[] => {
    const type = finishableFlowType(config, branch);
    return type ? [{ label: branch, action: () => modalStore.openFlowFinish(type, branch) }] : [];
  });
  return [
    // A single type needs no submenu.
    ...(types.length === 1 ? [start(types[0], flowStartTitle(types[0]))] : []),
    ...(types.length > 1 ? [{
      label: t('flow.startBranch', { flow }), action: noop, children: types.map(type => start(type, flowTypeName(type))),
    }] : []),
    // Always a submenu: it says which branch.
    ...(finish.length ? [{ label: t('flow.finishBranch', { flow }), action: noop, children: finish }] : []),
  ];
}

/** Every type and every branch of the repository's workflow. */
export function toolbarFlowMenu(branches: FlowBranches): MenuAction[] {
  const config = flowStore.usableConfig;
  if (!config) return [];
  const types = flowTypesOf(config);
  // Two prefixes can match one branch.
  return flowMenu(config, types, [...new Set(types.flatMap(type => branches[type] ?? []))]);
}

/** What the local branches on a commit allow: the types that start from one of
 *  them, as git-flow always starts from a branch's tip, and finishing them. */
export function commitFlowMenu(refs: readonly Ref[], headDetached: boolean): MenuAction[] {
  const config = flowStore.usableConfig;
  if (!config) return [];
  const branches = refs.filter(r => r.type === 'branch' || (r.type === 'head' && !headDetached)).map(r => r.name);
  const starts = new Set(branches.flatMap(branch => flowTypesFrom(config, branch)));
  return flowMenu(config, flowTypesOf(config).filter(type => starts.has(type)), branches);
}
