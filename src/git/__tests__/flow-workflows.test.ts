import { describe, it, expect } from 'vitest';
import { finishableFlowType, flowWorkflowOf } from '../flow-workflows';
import type { FlowConfig } from '../types';

/** Bases as `name:parent`, types as `name:parent`. */
function config(bases: string[], topics: string[]): FlowConfig {
  const split = (list: string[]) => list.map(entry => entry.split(':'));
  return {
    bases: split(bases).map(([name, parent]) => ({ name, parent: parent || null, autoUpdate: false })),
    topics: Object.fromEntries(split(topics).map(([type, parent]) => [type, {
      prefix: `${type}/`, startPoint: parent, parent, tagPrefix: null, finishes: true,
    }])),
  };
}

// That the real presets are recognized is checked in the integration tests.
describe('flowWorkflowOf', () => {
  it('goes by shape: any branch names, listed in any order, with extra types', () => {
    expect([
      config(['dev:master', 'master'], ['feature:dev', 'release:master', 'hotfix:master', 'docs:dev']),
      config(['trunk'], ['feature:trunk', 'bugfix:trunk']),
      config(['main:pre', 'live', 'pre:live'], ['feature:main', 'hotfix:live']),
    ].map(flowWorkflowOf)).toEqual(['classic', 'github', 'gitlab']);
  });

  it('is null for a setup that follows none of them', () => {
    for (const [why, own] of Object.entries({
      'no features': config(['main'], ['docs:main']),
      'releases from a single branch': config(['main'], ['feature:main', 'release:main']),
      'two branches, no releases': config(['main', 'develop:main'], ['feature:develop', 'hotfix:main']),
      'features into production': config(['main', 'develop:main'], ['feature:main', 'release:main', 'hotfix:main']),
      'branches side by side': config(['main', 'a:main', 'b:main'], ['feature:a', 'hotfix:main']),
      'a loop of parents': config(['a:b', 'b:a'], ['feature:a', 'release:b', 'hotfix:b']),
    })) expect(flowWorkflowOf(own), why).toBeNull();
  });
});

describe('finishableFlowType', () => {
  it('goes by the longest prefix, and never takes a long-lived branch or a bare prefix for one', () => {
    const own = config(['main', 'feature/main:main'], ['feature:main', 'feature/ui:main', 'support:main']);
    own.topics.support!.finishes = false;
    expect(['feature/x', 'feature/ui/x', 'feature/main', 'feature/', 'support/1', 'other'].map(b => finishableFlowType(own, b)))
      .toEqual(['feature', 'feature/ui', null, null, null, null]);
  });
});
