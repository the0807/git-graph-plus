import { describe, it, expect } from 'vitest';
import { run } from '../../../../src/pipelines/__tests__/run-fixture';
import { rerunScopes } from '../pipeline-rerun';

describe('rerunScopes', () => {
  it('offers what the forge can run again', () => {
    const request = run(1, { refKind: 'request' });
    expect([
      rerunScopes('github', run(1), 2), rerunScopes('github', run(1), 0), rerunScopes('github', request, 1),
      rerunScopes('gitlab', run(1), 2), rerunScopes('gitlab', request, 1), rerunScopes('gitlab', request, 0),
      rerunScopes('github', run(1, { state: 'running' }), 1),
    ]).toEqual([['failed', 'all'], ['all'], ['failed', 'all'], ['failed', 'all'], ['failed'], [], []]);
  });
});
