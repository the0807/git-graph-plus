import type { FlowBranchRole, FlowConfig, FlowInitType, FlowWorkflow } from './types';

/** The flow types with a wording of their own, in menu order. */
export const KNOWN_FLOW_TYPES = ['feature', 'bugfix', 'release', 'hotfix', 'support'] as const;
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
    types: ['feature', 'release', 'hotfix'],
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

/** Whether `value` names a workflow; a webview message carries it as a plain string. */
export function isFlowWorkflow(value: string): value is FlowWorkflow {
  return Object.hasOwn(FLOW_WORKFLOWS, value);
}
