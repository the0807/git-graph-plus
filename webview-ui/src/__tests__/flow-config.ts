import type { FlowConfig } from '../lib/types';

/** Classic Git Flow, as the host reports it. */
export const CLASSIC_FLOW: FlowConfig = {
  bases: [
    { name: 'main', parent: null, autoUpdate: false },
    { name: 'develop', parent: 'main', autoUpdate: true },
  ],
  topics: {
    feature: { prefix: 'feature/', startPoint: 'develop', parent: 'develop', tagPrefix: null, finishes: true },
    release: { prefix: 'release/', startPoint: 'develop', parent: 'main', tagPrefix: 'v', finishes: true },
    hotfix: { prefix: 'hotfix/', startPoint: 'main', parent: 'main', tagPrefix: 'v', finishes: true },
  },
};

/** GitHub Flow: features straight into main. */
export const GITHUB_FLOW: FlowConfig = {
  bases: [{ name: 'main', parent: null, autoUpdate: false }],
  topics: { feature: { prefix: 'feature/', startPoint: 'main', parent: 'main', tagPrefix: null, finishes: true } },
};

/** Git Flow with every usual type, and two the repository defines itself. */
export const CUSTOM_FLOW: FlowConfig = {
  bases: CLASSIC_FLOW.bases,
  topics: {
    'ui-task': { prefix: 'ui/', startPoint: 'develop', parent: 'develop', tagPrefix: null, finishes: true },
    docs: { prefix: 'docs/', startPoint: 'develop', parent: 'develop', tagPrefix: null, finishes: true },
    support: { prefix: 'support/', startPoint: 'main', parent: 'main', tagPrefix: null, finishes: false },
    bugfix: { prefix: 'bugfix/', startPoint: 'develop', parent: 'develop', tagPrefix: null, finishes: true },
    ...CLASSIC_FLOW.topics,
  },
};
