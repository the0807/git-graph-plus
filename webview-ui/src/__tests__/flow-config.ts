import type { FlowConfig } from '../lib/types';

/** Classic Git Flow, as the host reports it. */
export const CLASSIC_FLOW: FlowConfig = {
  bases: [
    { name: 'main', parent: null, autoUpdate: false },
    { name: 'develop', parent: 'main', autoUpdate: true },
  ],
  topics: {
    feature: { prefix: 'feature/', startPoint: 'develop', parent: 'develop', tagPrefix: null },
    release: { prefix: 'release/', startPoint: 'develop', parent: 'main', tagPrefix: 'v' },
    hotfix: { prefix: 'hotfix/', startPoint: 'main', parent: 'main', tagPrefix: 'v' },
  },
};

/** GitHub Flow: features straight into main. */
export const GITHUB_FLOW: FlowConfig = {
  bases: [{ name: 'main', parent: null, autoUpdate: false }],
  topics: { feature: { prefix: 'feature/', startPoint: 'main', parent: 'main', tagPrefix: null } },
};
