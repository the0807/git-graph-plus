import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ForgeError } from '../../pipelines/http';
import { run } from '../../pipelines/__tests__/run-fixture';
import { jobFixture } from '../../pipelines/__tests__/workflow-runs';
import type { JobRelations, PipelineApi, PipelineJob } from '../../pipelines/types';
import { setLogSink } from '../../utils/log';
import { PipelineDetails } from '../pipeline-details';

const P = 'https://github.com/o/r';
const WORKFLOW: JobRelations = { workflow: { jobs: { a: { needs: [] }, b: { needs: ['a'] } }, called: {} } };

describe('PipelineDetails, what jobs wait for', () => {
  const jobs = vi.fn<PipelineApi['jobs']>();
  const relations = vi.fn<PipelineApi['relations']>();
  const api = { jobs, relations } as Partial<PipelineApi> as PipelineApi;
  const warnings: string[] = [];
  let details: PipelineDetails;
  const ask = (waitForGraph = false, attempt?: number) => details.jobs(api, P, '7', undefined, { attempt, waitForGraph });

  beforeEach(() => {
    vi.useFakeTimers();
    details = new PipelineDetails();
    jobs.mockReset().mockResolvedValue([jobFixture('a'), jobFixture('b')]);
    relations.mockReset().mockResolvedValue(WORKFLOW);
    warnings.length = 0;
    setLogSink(text => { warnings.push(text); });
  });
  afterEach(() => { vi.useRealTimers(); setLogSink(null); });

  it('asks for it once, over polls and attempts', async () => {
    const first = await ask();
    expect(first.graph?.nodes.map(node => [node.id, node.needs])).toEqual([['a', []], ['b', ['a']]]);
    expect(first).not.toHaveProperty('graphPending');
    await ask();
    await ask(false, 1);
    expect(relations).toHaveBeenCalledTimes(1);
  });

  it('has what GitLab\'s jobs wait for', async () => {
    relations.mockResolvedValue({ needs: { b: ['a'] } });
    expect(await ask()).toEqual({ jobs: [jobFixture('a'), jobFixture('b', { needs: ['a'] })], graph: null });
  });

  it('marks the jobs of GitHub that may fail: those the file says so of, and all of a run that passed', async () => {
    const failed = [jobFixture('a', { state: 'failed' }), jobFixture('b', { state: 'failed' })];
    jobs.mockResolvedValue(failed);
    relations.mockResolvedValue({ workflow: { jobs: { a: { needs: [], mayFail: true }, b: { needs: ['a'] } }, called: {} } });
    const allowed = async (state: 'passed' | 'failed', attempt?: number) => (await details.jobs(api, P, '7', run(7, { state }), { attempt })).jobs.map(job => job.allowFailure);
    expect(await allowed('failed')).toEqual([true, false]);
    expect(await allowed('passed')).toEqual([true, true]);
    // How that one ended isn't known here.
    expect(await allowed('passed', 1)).toEqual([true, false]);
  });

  it('says that only a login could tell', async () => {
    relations.mockResolvedValue({ needsLogin: true });
    expect(await ask()).toMatchObject({ graph: null, needsLogin: true, jobs: [{}, {}] });
  });

  it('gives the jobs after two seconds without it, which a later look then waits for', async () => {
    let answer: (found: JobRelations) => void = () => {};
    relations.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    const first = ask();
    let done = false;
    void first.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(1999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toMatchObject({ graph: null, graphPending: true });
    const second = ask(true);
    await vi.advanceTimersByTimeAsync(10_000);
    answer(WORKFLOW);
    expect((await second).graph).not.toBeNull();
    expect(relations).toHaveBeenCalledTimes(1);
  });

  it('asks again only after a failure that may pass, and shows the jobs anyway', async () => {
    for (const [kind, asked] of [['offline', 2], ['rate-limited', 2], ['unauthorized', 2], ['not-found', 1], ['forbidden', 1], ['failed', 2]] as const) {
      details = new PipelineDetails();
      warnings.length = 0;
      relations.mockReset().mockRejectedValue(new ForgeError(kind, 'x'));
      expect(await ask(), kind).toMatchObject({ jobs: [{ id: 'a' }, { id: 'b' }], graph: null });
      await ask();
      expect(relations, kind).toHaveBeenCalledTimes(asked);
      expect(warnings, kind).toHaveLength(asked);
    }
  });

  it('asks again with another login, which can read more', async () => {
    await ask();
    details.onLogin();
    await ask();
    expect(relations).toHaveBeenCalledTimes(2);
  });

  it('fails as the jobs do', async () => {
    jobs.mockRejectedValue(new ForgeError('unauthorized', 'x'));
    relations.mockRejectedValue(new ForgeError('unauthorized', 'x'));
    await expect(ask()).rejects.toThrow('x');
  });

  it('shows what is to come only while the run goes on', async () => {
    const pending = async (job: PipelineJob) => { jobs.mockResolvedValue([job]); return (await ask()).graph?.nodes.map(node => node.unlisted?.name ?? null); };
    expect(await pending(jobFixture('a', { state: 'running' }))).toEqual([null, 'b']);
    expect(await pending(jobFixture('a'))).toEqual([null]);
  });
});
