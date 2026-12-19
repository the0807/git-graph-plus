import type { FlowBranchRole, FlowType, FlowWorkflow } from './types';

/** The flow types the extension offers, in menu order. */
export const FLOW_TYPES: readonly FlowType[] = ['feature', 'release', 'hotfix'];

interface Workflow {
  title: string;
  /** The long-lived branches and the names git-flow-next's preset gives them. */
  branches: readonly { role: FlowBranchRole; name: string }[];
  /** The one a repository has already: missing others start from it. */
  source: FlowBranchRole;
  types: readonly FlowType[];
  /** Whether finishing a release or hotfix tags it. */
  tags: boolean;
}

/** The workflows git-flow-next has a preset for, by the preset's name. */
export const FLOW_WORKFLOWS: Record<FlowWorkflow, Workflow> = {
  classic: {
    title: 'Git Flow',
    branches: [{ role: 'production', name: 'main' }, { role: 'develop', name: 'develop' }],
    source: 'production',
    types: FLOW_TYPES,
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
