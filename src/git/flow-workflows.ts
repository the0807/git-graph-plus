import type { FlowBranchRole, FlowConfig, FlowInitType, FlowWorkflow } from './types';

/** The flow types with a wording of their own, in menu order. */
export const KNOWN_FLOW_TYPES = ['feature', 'bugfix', 'release', 'hotfix', 'support'] as const satisfies readonly FlowInitType[];
export type KnownFlowType = typeof KNOWN_FLOW_TYPES[number];

export function isKnownFlowType(type: string): type is KnownFlowType {
  return (KNOWN_FLOW_TYPES as readonly string[]).includes(type);
}

/** The branch types of a workflow in menu order: its own ones last, by name. */
export function flowTypesOf(config: FlowConfig): string[] {
  const types = Object.keys(config.topics);
  return [
    ...KNOWN_FLOW_TYPES.filter(type => types.includes(type)),
    ...types.filter(type => !isKnownFlowType(type)).sort((a, b) => a.localeCompare(b)),
  ];
}

/** The branch types that start from `branch`, in menu order. */
export function flowTypesFrom(config: FlowConfig, branch: string): string[] {
  return flowTypesOf(config).filter(type => config.topics[type]?.startPoint === branch);
}

/** The type of a branch that can be finished, by its prefix (the longest, when
 *  one starts with another), or null for any other branch. */
export function finishableFlowType(config: FlowConfig, branch: string): string | null {
  if (config.bases.some(base => base.name === branch)) return null;
  const prefixOf = (type: string) => config.topics[type]?.prefix ?? '';
  const [type] = flowTypesOf(config)
    .filter(name => prefixOf(name) && branch.startsWith(prefixOf(name)) && branch !== prefixOf(name))
    .sort((a, b) => prefixOf(b).length - prefixOf(a).length);
  return type && config.topics[type]?.finishes ? type : null;
}

interface Workflow {
  title: string;
  /** The long-lived branches and the names git-flow-next's preset gives them. */
  branches: readonly { role: FlowBranchRole; name: string }[];
  /** The one a repository has already: missing others start from it. */
  source: FlowBranchRole;
  /** The types whose prefix can be chosen. */
  types: readonly FlowInitType[];
  /** Whether finishing a release or hotfix tags it. */
  tags: boolean;
}

/** The workflows git-flow-next has a preset for, by the preset's name. */
export const FLOW_WORKFLOWS: Record<FlowWorkflow, Workflow> = {
  classic: {
    title: 'Git Flow',
    branches: [{ role: 'production', name: 'main' }, { role: 'develop', name: 'develop' }],
    source: 'production',
    types: KNOWN_FLOW_TYPES,
    tags: true,
  },
  github: {
    title: 'GitHub Flow',
    branches: [{ role: 'main', name: 'main' }],
    source: 'main',
    types: ['feature'],
    tags: false,
  },
  gitlab: {
    title: 'GitLab Flow',
    branches: [
      { role: 'production', name: 'production' },
      { role: 'staging', name: 'staging' },
      { role: 'main', name: 'main' },
    ],
    source: 'main',
    types: ['feature', 'hotfix'],
    tags: false,
  },
};

/** Every workflow, in menu order. */
export const FLOW_WORKFLOW_NAMES: readonly FlowWorkflow[] = ['classic', 'github', 'gitlab'];

/** Whether `value` names a workflow; a webview message carries it as a plain string. */
export function isFlowWorkflow(value: string): value is FlowWorkflow {
  return Object.hasOwn(FLOW_WORKFLOWS, value);
}

/**
 * The preset a setup follows, or null for one of its own making. Told by its
 * shape, as the branches can have any name: how many long-lived ones lead from
 * production to where features go, and whether there are releases.
 */
export function flowWorkflowOf({ bases, topics }: FlowConfig): FlowWorkflow | null {
  const chain: string[] = [];
  let next = bases.filter(b => !b.parent);
  while (next.length === 1 && chain.length < bases.length) {
    const { name } = next[0];
    chain.push(name);
    next = bases.filter(b => b.parent === name);
  }
  if (chain.length !== bases.length || topics.feature?.parent !== chain.at(-1)) return null;
  return FLOW_WORKFLOW_NAMES.find(name => {
    const { branches, types } = FLOW_WORKFLOWS[name];
    return branches.length === chain.length
      && types.includes('release') === !!topics.release;
  }) ?? null;
}
