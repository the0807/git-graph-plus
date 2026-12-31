import { describe, it, expect } from 'vitest';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import { ready } from '../../../__tests__/pipelines-fixture';
import { pipelineStore } from '../pipelines.svelte';
import { uiStore } from '../ui.svelte';

const [A, B] = ['a'.repeat(40), 'b'.repeat(40)];

describe('pipelineStore', () => {
  it('groups the runs by commit, with one state for each', () => {
    pipelineStore.data = ready([
      run(4, { hash: A, workflow: '2', state: 'failed' }), run(3, { hash: A }), run(2, { hash: B, state: 'running', finishedAt: null }),
    ]);
    expect(pipelineStore.runsOf(A).map(r => r.id)).toEqual(['4', '3']);
    expect([A, B, 'c'].map(h => pipelineStore.stateOf(h))).toEqual(['failed', 'running', null]);
  });

  it('opens the run that gave the commit its state', () => {
    pipelineStore.data = ready([run(4, { hash: A }), run(3, { hash: A, workflow: '2', state: 'failed' })]);
    pipelineStore.open(A);
    expect([uiStore.viewMode, pipelineStore.selectedRunId]).toEqual(['pipelines', '3']);
  });

  it('drops a filter that would hide the run it opens, and only then', () => {
    pipelineStore.data = ready([run(4, { hash: A }), run(3, { hash: B, state: 'failed' })]);
    pipelineStore.filter.toggleState('failed');
    pipelineStore.open(B);
    expect(pipelineStore.filter.active).toBe(true);
    pipelineStore.open(A);
    expect(pipelineStore.filter.active).toBe(false);
  });

  it('lets go of a request that was interrupted', () => {
    pipelineStore.change({ type: 'cancelPipeline', payload: { remote: 'origin', runId: '1' } });
    pipelineStore.settled('push');
    expect(pipelineStore.changing).toBe('cancelPipeline');
    pipelineStore.settled(undefined);
    expect(pipelineStore.changing).toBeNull();
  });

  it('knows no runs without a connection, nor after a switch', () => {
    pipelineStore.data = { remotes: ['origin'], remote: null, state: 'unsupported', host: 'example.com' };
    expect(pipelineStore.stateOf(A)).toBeNull();
    pipelineStore.data = ready([run(1, { hash: A })]);
    pipelineStore.selectedRunId = '1';
    pipelineStore.filter.query = 'x';
    pipelineStore.pickedJob = { remote: 'origin', runId: '1', id: '7', earlier: false };
    expect(pipelineStore.stateOf(A)).toBe('passed');
    pipelineStore.clear();
    expect([pipelineStore.data, pipelineStore.selectedRunId, pipelineStore.stateOf(A), pipelineStore.filter.query, pipelineStore.pickedJob]).toEqual([null, null, null, '', null]);
  });
});
