import { describe, expect, it } from 'vitest';
import { commitState, currentRuns, failedJobs, githubState, gitlabState } from '../status';
import type { PipelineJob, PipelineRun, PipelineState } from '../types';

const run = (id: string, state: PipelineState, over: Partial<PipelineRun> = {}): PipelineRun => ({
  id, name: 'CI', number: id, state, ref: 'main', refKind: 'branch', hash: 'a', title: '', actor: '',
  startedAt: `2026-01-01T00:00:${id.padStart(2, '0')}Z`, finishedAt: null, url: '', workflow: 'ci', ...over,
});

describe('githubState', () => {
  it('reads the conclusion of a completed run, else its status', () => {
    const cases: [string, string | null, PipelineState][] = [
      ['completed', 'success', 'passed'], ['completed', 'neutral', 'passed'], ['completed', 'failure', 'failed'],
      ['completed', 'timed_out', 'failed'], ['completed', 'startup_failure', 'failed'], ['completed', 'action_required', 'pending'],
      ['completed', 'cancelled', 'canceled'], ['completed', 'skipped', 'canceled'], ['completed', 'stale', 'canceled'],
      ['in_progress', null, 'running'], ['queued', null, 'pending'], ['waiting', null, 'pending'], ['something_new', null, 'pending'],
    ];
    for (const [status, conclusion, expected] of cases) expect(githubState(status, conclusion), `${status}/${conclusion}`).toBe(expected);
  });
});

describe('gitlabState', () => {
  it('maps every status', () => {
    const cases: [string, PipelineState][] = [
      ['success', 'passed'], ['failed', 'failed'], ['canceled', 'canceled'], ['skipped', 'canceled'], ['running', 'running'], ['canceling', 'running'],
      ['created', 'pending'], ['pending', 'pending'], ['manual', 'pending'], ['waiting_for_resource', 'pending'], ['something_new', 'pending'],
    ];
    for (const [status, expected] of cases) expect(gitlabState(status), status).toBe(expected);
  });
});

describe('commitState', () => {
  it('shows what needs attention first', () => {
    const order: PipelineState[] = ['failed', 'running', 'pending', 'canceled', 'passed'];
    order.forEach((expected, i) => {
      const runs = order.slice(i).reverse().map((state, n) => run(String(n), state, { workflow: state }));
      expect(commitState(runs)).toBe(expected);
    });
    expect(commitState([])).toBeNull();
  });

  it('counts only the latest run of a workflow on a ref', () => {
    expect(commitState([run('1', 'failed'), run('2', 'passed')])).toBe('passed');
    expect(commitState([run('2', 'passed'), run('1', 'failed')])).toBe('passed');
    expect(commitState([run('1', 'failed', { ref: 'v1', refKind: 'tag' }), run('2', 'passed')])).toBe('failed');
  });
});

describe('currentRuns', () => {
  it('has the latest of each workflow and ref, what needs a look first and then the latest', () => {
    const runs = [
      run('1', 'failed', { workflow: 'lint' }), run('5', 'failed'), run('6', 'passed'), run('2', 'passed', { ref: 'v1', refKind: 'tag' }), run('3', 'passed', { ref: 'v2', refKind: 'tag' }),
    ];
    expect(currentRuns(runs).map(r => r.id)).toEqual(['1', '6', '3', '2']);
  });
});

describe('failedJobs', () => {
  it('leaves out a job that may fail', () => {
    const job = (id: string, state: PipelineState, allowFailure = false): PipelineJob =>
      ({ id, name: id, stage: null, state, allowFailure, queuedAt: null, startedAt: null, finishedAt: null, url: '', steps: [] });
    expect(failedJobs([job('1', 'failed', true), job('2', 'passed'), job('3', 'failed')]).map(j => j.id)).toEqual(['3']);
  });
});
