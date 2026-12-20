import { describe, it, expect } from 'vitest';
import { flowFinishSteps } from '../flow-finish-steps';
import { CLASSIC_FLOW, GITHUB_FLOW } from '../../../__tests__/flow-config';

describe('flowFinishSteps', () => {
  it('merges, tags, updates the branches that follow and deletes, as the type says', () => {
    expect(flowFinishSteps(CLASSIC_FLOW, CLASSIC_FLOW.topics.release!, '1.0')).toEqual([
      { kind: 'merge', target: 'main' },
      { kind: 'tag', tag: 'v1.0' },
      { kind: 'sync', target: 'main', child: 'develop' },
      { kind: 'delete' },
    ]);
    expect(flowFinishSteps(CLASSIC_FLOW, CLASSIC_FLOW.topics.feature!, 'x')).toEqual([
      { kind: 'merge', target: 'develop' }, { kind: 'delete' }, { kind: 'checkout', target: 'develop' },
    ]);
    expect(flowFinishSteps(GITHUB_FLOW, GITHUB_FLOW.topics.feature!, 'x')).toEqual([
      { kind: 'merge', target: 'main' }, { kind: 'delete' }, { kind: 'checkout', target: 'main' },
    ]);
  });

  it('leaves out a branch that is not updated on its own, as in GitLab Flow', () => {
    const hotfix = { prefix: 'hotfix/', startPoint: 'production', parent: 'production', tagPrefix: null, finishes: true };
    const config = {
      bases: [{ name: 'production', parent: null, autoUpdate: false }, { name: 'staging', parent: 'production', autoUpdate: false }],
      topics: { hotfix },
    };
    expect(flowFinishSteps(config, hotfix, 'x').map(s => s.kind)).toEqual(['merge', 'delete', 'checkout']);
  });
});
