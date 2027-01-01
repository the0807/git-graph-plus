import { describe, expect, it, vi } from 'vitest';
import { gitlabApi } from '../gitlab';
import { ForgeError } from '../http';
import { projectFor } from '../project';
import type { ApiRequest, RunsFilter } from '../types';

const project = projectFor('git@gitlab.com:a/b/c.git')!;
const P = '/projects/a%2Fb%2Fc';
const PIPE = { id: 7, name: null, status: 'success', ref: 'main', sha: 'abc', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:02:00Z', web_url: 'https://gitlab.com/a/b/c/-/pipelines/7' };
function api(answer: (r: ApiRequest) => unknown, bridges: () => unknown = () => []) {
  const send = vi.fn(async (r: ApiRequest) => { const a = r.path.includes('/bridges?') ? bridges() : answer(r); return typeof a === 'string' ? a : JSON.stringify(a); });
  return { send, api: gitlabApi(project, send, ref => ref === 'v1') };
}

describe('gitlabApi', () => {
  it('lists pipelines, naming a merge request by its number', async () => {
    const { send, api: gl } = api(() => [PIPE, { ...PIPE, id: 8, status: 'running', ref: 'v1' }, { ...PIPE, id: 9, ref: 'refs/merge-requests/12/head' }]);
    const { runs } = await gl.listRuns({ hash: 'abc' });
    expect(send.mock.calls[0][0]).toEqual({ method: 'GET', path: `${P}/pipelines?per_page=50&page=1&sha=abc` });
    expect(runs[0]).toEqual({
      id: '7', name: '', number: '7', state: 'passed', ref: 'main', refKind: 'branch', hash: 'abc', title: '', actor: '',
      startedAt: PIPE.created_at, finishedAt: PIPE.updated_at, url: PIPE.web_url, workflow: '',
    });
    expect(runs.slice(1).map(r => [r.ref, r.refKind, r.finishedAt])).toEqual([['v1', 'tag', null], ['!12', 'request', PIPE.updated_at]]);
  });

  it('asks for the pipelines of many commits, no more at once than GitLab takes', async () => {
    const hashes = Array.from({ length: 16 }, (_, i) => i.toString(16).padStart(40, '0'));
    const { send, api: gl } = api(() => ({ data: { project: { c0: { nodes: [
      { id: 'gid://gitlab/Ci::Pipeline/7', status: 'SUCCESS', ref: 'refs/merge-requests/12/head', createdAt: 'a', finishedAt: 'b' },
      { id: 'gid://gitlab/Ci::Pipeline/6', status: 'RUNNING', ref: 'v1', createdAt: 'a', finishedAt: null },
    ] } } } }));
    const runs = await gl.runsOfCommits(hashes);
    expect(send.mock.calls.map(([r]) => [r.method, r.path])).toEqual([['POST', '/graphql'], ['POST', '/graphql']]);
    expect(send.mock.calls[0][0].body!.query).toContain('project(fullPath: "a/b/c")');
    expect(runs.slice(0, 2)).toEqual([
      { id: '7', name: '', number: '7', state: 'passed', ref: '!12', refKind: 'request', hash: hashes[0], title: '', actor: '', startedAt: 'a', finishedAt: 'b', url: 'https://gitlab.com/a/b/c/-/pipelines/7', workflow: '' },
      { id: '6', name: '', number: '6', state: 'running', ref: 'v1', refKind: 'tag', hash: hashes[0], title: '', actor: '', startedAt: 'a', finishedAt: null, url: 'https://gitlab.com/a/b/c/-/pipelines/6', workflow: '' },
    ]);
  });

  it('knows a pipeline that waits for somebody', async () => {
    const { api: gl } = api(() => [{ ...PIPE, status: 'manual' }, { ...PIPE, status: 'created' }]);
    expect((await gl.listRuns({})).runs.map(r => [r.state, r.onHold])).toEqual([['pending', 'manual'], ['pending', undefined]]);
  });

  it('keeps a job that ran again in its stage, though its id is past the later ones', async () => {
    const job = (id: number, name: string, stage: string) => ({ id, name, stage, status: 'success', web_url: '' });
    const { api: gl } = api(() => [job(9, 'lint', 'test'), job(3, 'deploy', 'deploy'), job(2, 'unit', 'test')]);
    expect((await gl.jobs('7')).map(j => [j.stage, j.name])).toEqual([['test', 'unit'], ['test', 'lint'], ['deploy', 'deploy']]);
  });

  it('lists jobs in the order they run', async () => {
    const { api: gl } = api(() => [
      { id: 3, name: 'deploy', stage: 'deploy', status: 'manual', web_url: 'u' },
      { id: 1, name: 'lint', stage: 'test', status: 'failed', allow_failure: true, started_at: 'a', finished_at: 'b', web_url: 'u' },
    ]);
    expect(await gl.jobs('7')).toEqual([
      { id: '1', offers: 'rerun', name: 'lint', stage: 'test', state: 'failed', allowFailure: true, queuedAt: null, startedAt: 'a', finishedAt: 'b', url: 'u', steps: [] },
      { id: '3', offers: 'start', name: 'deploy', stage: 'deploy', state: 'pending', onHold: 'manual', allowFailure: false, queuedAt: null, startedAt: null, finishedAt: null, url: 'u', steps: [] },
    ]);
  });

  it('has the jobs that start another pipeline too, which GitLab lists apart', async () => {
    const jobs = () => [{ id: 1, name: 'lint', stage: 'test', status: 'success', web_url: 'u' }];
    const { api: gl } = api(jobs, () => [
      { id: 3, name: 'qa', stage: 'qa', status: 'manual', web_url: 'b3', downstream_pipeline: null },
      { id: 2, name: 'child', stage: 'test', status: 'success', web_url: 'b2', downstream_pipeline: { web_url: 'https://gitlab.com/x/-/pipelines/9' } },
    ]);
    const found = await gl.jobs('7');
    expect(found.map(j => [j.stage, j.name, j.state, j.trigger, j.offers])).toEqual([
      ['test', 'lint', 'passed', undefined, 'rerun'], ['test', 'child', 'passed', { url: 'https://gitlab.com/x/-/pipelines/9' }, undefined], ['qa', 'qa', 'pending', { url: null }, undefined],
    ]);
  });

  it('asks for those once in a pipeline without any, and does without on a server that has no such list', async () => {
    const jobs = () => [{ id: 1, name: 'lint', stage: 'test', status: 'success', web_url: 'u' }];
    const { send, api: gl } = api(jobs);
    await gl.jobs('7');
    // Another one is made for each look.
    await gitlabApi(project, send, () => false).jobs('7');
    expect(send.mock.calls.filter(([r]) => r.path.includes('/bridges?'))).toHaveLength(1);
    expect(await api(jobs, () => { throw new ForgeError('not-found', 'x'); }).api.jobs('7')).toHaveLength(1);
    await expect(api(jobs, () => { throw new ForgeError('offline', 'x'); }).api.jobs('7')).rejects.toThrow();
  });

  it('asks GraphQL what each job waits for, on all pages', async () => {
    const page = (nodes: object[], endCursor: string | null) => ({ data: { project: { pipeline: { jobs: { nodes, pageInfo: { hasNextPage: endCursor !== null, endCursor } } } } } });
    const { send, api: gl } = api(r => (r.body!.query.includes('after: "c1"') ? page([{ name: 'z', needs: { nodes: [{ name: 'a' }, { name: 'b' }] } }], null) : page([{ name: 'a', needs: { nodes: [] } }, { name: 'b', needs: null }], 'c1')));
    expect(await gl.relations('7')).toEqual({ needs: { z: ['a', 'b'] } });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].body!.query).toContain('pipeline(id: "gid://gitlab/Ci::Pipeline/7")');
    await expect(gl.relations('7") { id }')).rejects.toThrow();
  });

  it('has no needs from a server too old to tell, but fails as any other query does', async () => {
    const old = api(() => ({ errors: [{ message: "Field 'needs' doesn't exist on type 'CiJob'" }] }));
    expect(await old.api.relations('7')).toBeNull();
    expect(await api(() => ({ data: { project: null } })).api.relations('7')).toBeNull();
    await expect(api(() => ({ data: null, errors: [{ message: 'Timeout on validation of query' }] })).api.relations('7')).rejects.toMatchObject({ kind: 'failed' });
  });

  it('puts a retried job where it ran first, with how it went before', async () => {
    const at = (id: number, name: string, stage: string, status: string) => ({ id, name, stage, status, web_url: 'u' });
    const { send, api: gl } = api(() => [at(9, 'unit', 'test', 'success'), at(8, 'unit', 'test', 'failed'), at(3, 'deploy', 'deploy', 'success'), at(2, 'lint', 'test', 'success'), at(1, 'unit', 'test', 'failed')]);
    const jobs = await gl.jobs('7');
    expect(send.mock.calls[0][0].path).toBe(`${P}/pipelines/7/jobs?include_retried=true&per_page=100&page=1`);
    expect(jobs.map(j => j.id)).toEqual(['9', '2', '3']);
    expect(jobs[0].earlier?.map(j => [j.id, j.state, j.offers])).toEqual([['8', 'failed', undefined], ['1', 'failed', undefined]]);
    expect(jobs[1]).not.toHaveProperty('earlier');
  });

  it('says since when a job waits, which GitLab gives as a duration', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-01-01T00:10:00Z') });
    try {
      const { api: gl } = api(() => [
        { id: 1, name: 'a', stage: 's', status: 'success', started_at: '2026-01-01T00:05:00.000Z', queued_duration: 6.5, web_url: 'u' },
        { id: 2, name: 'b', stage: 's', status: 'pending', started_at: null, queued_duration: 60, web_url: 'u' },
        { id: 3, name: 'c', stage: 's', status: 'created', started_at: null, queued_duration: null, web_url: 'u' },
      ]);
      expect((await gl.jobs('7')).map(j => j.queuedAt)).toEqual(['2026-01-01T00:04:53.500Z', '2026-01-01T00:09:00.000Z', null]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('knows whether the user may run pipelines again', async () => {
    const may = (project: unknown) => api(() => ({ data: { project } })).api.mayChange();
    expect([await may({ userPermissions: { pushCode: true } }), await may({ userPermissions: { pushCode: false } })]).toEqual([true, false]);
    // A query that failed answers 200 too.
    await expect(may(null)).rejects.toThrow();
  });

  it('retries the failed jobs, or starts a new pipeline on the ref', async () => {
    const { send, api: gl } = api(() => ({}));
    const [branch, , request] = (await api(() => [PIPE, PIPE, { ...PIPE, ref: 'refs/merge-requests/12/merge' }]).api.listRuns({})).runs;
    await gl.rerun(branch, 'failed');
    await gl.rerun(branch, 'all');
    await gl.rerun(request, 'failed');
    await gl.cancel('7');
    expect(send.mock.calls.map(([r]) => r)).toEqual([
      { method: 'POST', path: `${P}/pipelines/7/retry` }, { method: 'POST', path: `${P}/pipeline`, body: { ref: 'main' } },
      { method: 'POST', path: `${P}/pipelines/7/retry` }, { method: 'POST', path: `${P}/pipelines/7/cancel` },
    ]);
    await expect(gl.rerun(request, 'all')).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(4);
  });

  it('runs one job again and cancels one', async () => {
    const { send, api: gl } = api(() => ({}));
    await gl.changeJob('5', 'rerun');
    await gl.changeJob('5', 'cancel');
    await gl.changeJob('5', 'start');
    await expect(gl.changeJob('../5', 'cancel')).rejects.toThrow();
    expect(send.mock.calls.map(([r]) => r)).toEqual([{ method: 'POST', path: `${P}/jobs/5/retry` }, { method: 'POST', path: `${P}/jobs/5/cancel` }, { method: 'POST', path: `${P}/jobs/5/play` }]);
  });

  it('knows what can be done with a job', async () => {
    const offers = async (...states: string[]) => (await api(() => states.map((status, id) => ({ id, name: `j${id}`, stage: 's', status, web_url: '' }))).api.jobs('7')).map(job => job.offers);
    expect(await offers('success', 'failed', 'canceled')).toEqual(['rerun', 'rerun', 'rerun']);
    expect(await offers('created', 'pending', 'preparing', 'waiting_for_resource', 'waiting_for_callback', 'running')).toEqual(Array(6).fill('cancel'));
    expect(await offers('manual')).toEqual(['start']);
    expect(await offers('skipped', 'scheduled', 'canceling')).toEqual(Array(3).fill(undefined));
  });

  it('refuses an id that is not a number before it asks', async () => {
    const { send, api: gl } = api(() => ({}));
    for (const id of ['', '../1', '1?x']) {
      await expect(gl.jobs(id)).rejects.toThrow();
      await expect(gl.log(id)).rejects.toThrow();
      await expect(gl.cancel(id)).rejects.toThrow();
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('lists only a few of the latest, and tells whether there are more', async () => {
    const { send, api: gl } = api(() => Array.from({ length: 20 }, () => PIPE));
    expect((await gl.listRuns({ few: true })).hasMore).toBe(true);
    expect(send.mock.calls[0][0].path).toBe(`${P}/pipelines?per_page=20&page=1`);
  });

  it('finds pipelines by ref, state and being of a merge request', () => {
    const { api: gl } = api(() => []);
    const matches = (filter: Partial<RunsFilter>) => gl.queriesFor({ refs: [], requestsOnly: false, states: [], ...filter }).map(q => q.match);
    expect(matches({ refs: ['v1'] })).toEqual([{ ref: 'v1' }]);
    expect(matches({ requestsOnly: true, states: ['failed'] })).toEqual([{ source: 'merge_request_event', status: 'failed' }]);
  });
});
