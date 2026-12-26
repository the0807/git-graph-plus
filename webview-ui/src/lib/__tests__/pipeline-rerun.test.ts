import { describe, it, expect } from 'vitest';
import { run } from '../../../../src/pipelines/__tests__/run-fixture';
import { headerActions, jobAction, rerunScopes } from '../pipeline-rerun';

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

describe('jobAction', () => {
  it('leaves the jobs of a GitHub run alone until it ends', () => {
    const active = run(1, { state: 'running' });
    expect([
      jobAction('github', run(1), { offers: 'rerun' }), jobAction('github', active, { offers: 'rerun' }), jobAction('github', run(1), {}),
      jobAction('gitlab', active, { offers: 'rerun' }), jobAction('gitlab', active, { offers: 'cancel' }),
    ]).toEqual(['rerun', null, null, 'rerun', 'cancel']);
  });
});

describe('headerActions', () => {
  it('puts what can be done with the run and with its job together', () => {
    const active = run(1, { state: 'running' });
    expect([
      headerActions('github', run(1), ['all'], { offers: 'rerun' }), headerActions('github', run(1), ['all'], null),
      headerActions('github', active, [], { offers: 'rerun' }), headerActions('gitlab', active, [], { offers: 'cancel' }),
      headerActions('gitlab', active, [], { offers: 'rerun' }), headerActions('gitlab', run(1, { refKind: 'request' }), [], { offers: 'rerun' }),
      headerActions('gitlab', run(1), [], null),
    ]).toEqual([
      [{ action: 'rerun', targets: ['Pipeline', 'Job'] }], [{ action: 'rerun', targets: ['Pipeline'] }],
      [{ action: 'cancel', targets: ['Pipeline'] }], [{ action: 'cancel', targets: ['Pipeline', 'Job'] }],
      [{ action: 'cancel', targets: ['Pipeline'] }, { action: 'rerun', targets: ['Job'] }], [{ action: 'rerun', targets: ['Job'] }],
      [],
    ]);
  });
});
