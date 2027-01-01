import { beforeEach, describe, expect, it } from 'vitest';
import type { JobGraph, PipelineJob } from '../../../../../src/pipelines/types';
import { replyToLatest, settle } from '../../../__tests__/host-reply';
import { pipelineStore } from '../../stores/pipelines.svelte';
import { RunDetail } from '../run-detail.svelte';

const job = (id: string): PipelineJob => ({ id, name: id, stage: null, state: 'passed', allowFailure: false, queuedAt: null, startedAt: null, finishedAt: null, url: '', steps: [] });
const graph = (): JobGraph => ({ nodes: [{ id: 'a', title: 'a', jobIds: ['a'], needs: [] }] });

beforeEach(() => { pipelineStore.pickedJob = null; pipelineStore.pickedAttempt = null; });

describe('RunDetail', () => {
  it('asks again at once for what the jobs wait for when they came first', async () => {
    const detail = new RunDetail('origin', '1');
    detail.loadJobs();
    replyToLatest('getPipelineJobs', 'pipelineJobs', { jobs: [job('a')], graph: null, graphPending: true });
    await settle();
    expect(detail.jobs).toHaveLength(1);
    expect(detail.loadingJobs).toBe(true);
    expect(globalThis.__postedMessages.at(-1)!.data).toMatchObject({ type: 'getPipelineJobs', payload: { waitForGraph: true } });
    replyToLatest('getPipelineJobs', 'pipelineJobs', { jobs: [job('a')], graph: graph() });
    await settle();
    expect(detail.graph).toEqual(graph());
    expect(detail.loadingJobs).toBe(false);
  });

  it('keeps what it has when an answer brings nothing new', async () => {
    const detail = new RunDetail('origin', '1');
    const answer = async () => { detail.loadJobs(); replyToLatest('getPipelineJobs', 'pipelineJobs', { jobs: [job('a')], graph: graph() }); await settle(); };
    await answer();
    const { jobs, graph: first } = detail;
    await answer();
    expect(detail.jobs).toBe(jobs);
    expect(detail.graph).toBe(first);
  });

  it('takes no answer once it is canceled', async () => {
    const detail = new RunDetail('origin', '1');
    detail.loadJobs();
    detail.cancel();
    replyToLatest('getPipelineJobs', 'pipelineJobs', { jobs: [job('a')], graph: graph() });
    await settle();
    expect(detail.jobs).toBeNull();
  });
});
