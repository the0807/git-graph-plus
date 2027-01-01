import { describe, expect, it, vi } from 'vitest';
import { githubApi } from '../github';
import { ForgeError } from '../http';
import { projectFor } from '../project';
import type { ApiRequest, RunsFilter } from '../types';

const project = projectFor('git@github.com:o/r.git')!;
const RUN = {
  id: 7, name: 'CI', run_number: 42, status: 'completed', conclusion: 'failure', head_branch: 'v1', head_sha: 'abc', display_title: 'Fix it',
  actor: { login: 'ann' }, run_started_at: '2026-01-01T00:00:00Z', created_at: '2025-12-31T00:00:00Z', updated_at: '2026-01-01T00:02:00Z', html_url: 'https://github.com/o/r/actions/runs/7', workflow_id: 9,
};
function api(answer: (r: ApiRequest) => unknown) {
  const send = vi.fn(async (r: ApiRequest) => { const a = answer(r); return typeof a === 'string' ? a : JSON.stringify(a); });
  return { send, api: githubApi(project, send, (ref, hash) => ref === 'v1' && hash === 'abc') };
}

describe('githubApi', () => {
  it('lists runs with one request', async () => {
    const { send, api: gh } = api(() => ({ workflow_runs: [RUN, { ...RUN, id: 8, status: 'in_progress', conclusion: null, head_branch: 'main', actor: null }] }));
    const { runs, hasMore } = await gh.listRuns({ page: 2 });
    expect(send.mock.calls).toEqual([[{ method: 'GET', path: '/repos/o/r/actions/runs?per_page=50&page=2' }]]);
    expect(hasMore).toBe(false);
    expect(runs[0]).toEqual({
      id: '7', name: 'CI', number: '42', state: 'failed', ref: 'v1', refKind: 'tag', hash: 'abc', title: 'Fix it', actor: 'ann',
      startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:02:00Z', url: RUN.html_url, workflow: '9',
    });
    expect(runs[1]).toMatchObject({ state: 'running', refKind: 'branch', finishedAt: null, actor: '' });
  });

  it('tells a pull request from a branch, and whose branch a fork\'s is', async () => {
    const own = { full_name: 'o/r' };
    const pr = { ...RUN, event: 'pull_request', head_branch: 'main', repository: own };
    const { api: gh } = api(() => ({ workflow_runs: [
      { ...pr, head_repository: { full_name: 'ann/r' } }, { ...pr, head_repository: own }, { ...pr, head_repository: null },
      { ...pr, event: 'push', head_repository: own }, { ...RUN, event: 'push' },
    ] }));
    expect((await gh.listRuns({})).runs.map(r => [r.ref, r.refKind])).toEqual([['ann:main', 'request'], ['main', 'request'], ['main', 'request'], ['main', 'branch'], ['v1', 'tag']]);
  });

  it('does not take the day GitHub cleaned a run up for its end', async () => {
    const { api: gh } = api(() => ({ workflow_runs: [{ ...RUN, updated_at: '2026-04-01T00:00:00Z' }] }));
    expect((await gh.listRuns({})).runs[0]).toMatchObject({ state: 'failed', finishedAt: null });
  });

  it('knows a run that waits for somebody', async () => {
    const { api: gh } = api(() => ({ workflow_runs: [{ ...RUN, status: 'waiting', conclusion: null }, { ...RUN, conclusion: 'action_required' }, { ...RUN, status: 'queued', conclusion: null }] }));
    expect((await gh.listRuns({})).runs.map(r => [r.state, r.onHold])).toEqual([['pending', 'approval'], ['pending', 'approval'], ['pending', undefined]]);
  });

  it('asks for the runs of one commit', async () => {
    const { send, api: gh } = api(() => ({ workflow_runs: [] }));
    await gh.listRuns({ hash: 'abc' });
    expect(send.mock.calls[0][0].path).toBe('/repos/o/r/actions/runs?per_page=50&page=1&head_sha=abc');
  });

  it('asks for the runs of many commits in one query, 40 at a time', async () => {
    const hashes = Array.from({ length: 41 }, (_, i) => i.toString(16).padStart(40, '0'));
    const suite = {
      status: 'COMPLETED', conclusion: 'FAILURE', branch: { name: 'main' },
      workflowRun: { databaseId: 7, runNumber: 42, runAttempt: 1, event: 'pull_request', url: 'u', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:02:00Z', workflow: { name: 'CI', databaseId: 9 } },
    };
    const { send, api: gh } = api(() => ({ data: { repository: { c0: { checkSuites: { nodes: [suite, { ...suite, workflowRun: null }] } }, c1: null, c2: {} } } }));
    const runs = await gh.runsOfCommits(hashes);
    expect(send.mock.calls.map(([r]) => [r.method, r.path])).toEqual([['POST', '/graphql'], ['POST', '/graphql']]);
    const query = send.mock.calls[0][0].body!.query;
    expect(query).toContain('repository(owner: "o", name: "r")');
    expect(query).toContain(`c39: object(oid: "${hashes[39]}")`);
    expect(query).not.toContain(hashes[40]);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toEqual({
      id: '7', name: 'CI', number: '42', state: 'failed', ref: 'main', refKind: 'request', hash: hashes[0], title: '', actor: '',
      startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:02:00Z', url: 'u', workflow: '9',
    });
  });

  it('does not count a rerun from when the run was first made', async () => {
    const workflowRun = { databaseId: 7, runNumber: 42, runAttempt: 2, url: 'u', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:19:00Z', workflow: { name: 'CI', databaseId: 9 } };
    const { api: gh } = api(() => ({ data: { repository: { c0: { checkSuites: { nodes: [{ status: 'COMPLETED', conclusion: 'SUCCESS', branch: null, workflowRun }] } } } } }));
    expect((await gh.runsOfCommits(['a'.repeat(40)]))[0]).toMatchObject({ state: 'passed', finishedAt: null });
  });

  it('does not ask a GitHub server for a field only the cloud has', async () => {
    const asks = async (url: string) => {
      const workflowRun = { databaseId: 7, runNumber: 42, url: 'u', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:02:00Z', workflow: { name: 'CI', databaseId: 9 } };
      const send = vi.fn(async (_: ApiRequest) => JSON.stringify({ data: { repository: { c0: { checkSuites: { nodes: [{ status: 'COMPLETED', conclusion: 'SUCCESS', branch: null, workflowRun }] } } } } }));
      const [found] = await githubApi(projectFor(url, { 'ghe.corp.com': 'github', 'corp.ghe.com': 'github' })!, send, () => false).runsOfCommits(['a'.repeat(40)]);
      return [send.mock.calls[0][0].body!.query.includes('runAttempt'), found.finishedAt === null];
    };
    expect(await asks('https://ghe.corp.com/o/r')).toEqual([false, true]);
    expect((await asks('https://corp.ghe.com/o/r'))[0]).toBe(true);
  });

  it('fails when the query does', async () => {
    const { api: gh } = api(() => ({ data: { repository: null }, errors: [{ message: 'x' }] }));
    await expect(gh.runsOfCommits(['a'.repeat(40)])).rejects.toThrow(ForgeError);
  });

  it('reads every page of jobs, with their steps', async () => {
    const job = (id: number) => ({ id, name: `j${id}`, status: 'completed', conclusion: 'success', created_at: 'q', started_at: 'a', completed_at: 'b', html_url: 'u', steps: [{ name: 's', status: 'queued', conclusion: null }] });
    const { send, api: gh } = api(r => ({ jobs: r.path.endsWith('page=1') ? Array.from({ length: 100 }, (_, i) => job(i + 1)) : [job(101)] }));
    const jobs = await gh.jobs('7');
    expect(jobs).toHaveLength(101);
    expect(send).toHaveBeenCalledTimes(2);
    expect(jobs[0]).toEqual({ id: '1', offers: 'rerun', name: 'j1', stage: null, state: 'passed', allowFailure: false, queuedAt: 'q', startedAt: 'a', finishedAt: 'b', url: 'u', steps: [{ name: 's', state: 'pending', startedAt: null, finishedAt: null }] });
  });

  it('says how often a run ran only when it ran again', async () => {
    const { runs } = await api(() => ({ workflow_runs: [{ ...RUN, run_attempt: 1 }, { ...RUN, run_attempt: 3 }] })).api.listRuns({});
    expect(runs.map(run => run.attempt)).toEqual([undefined, 3]);
  });

  it('reads the attempts before the latest, and the jobs of one', async () => {
    const { send, api: gh } = api(r => {
      if (r.path.endsWith('/attempts/1')) throw new ForgeError('not-found', 'x');
      return r.path.includes('/jobs?') ? { jobs: [] } : { ...RUN, run_attempt: 2 };
    });
    // GitHub no longer has the first one.
    expect(await gh.attempts('7', 3)).toEqual([{ attempt: 2, state: 'failed', startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:02:00Z', url: `${RUN.html_url}/attempts/2` }]);
    await gh.jobs('7', 2);
    expect(send.mock.calls.at(-1)![0].path).toBe('/repos/o/r/actions/runs/7/attempts/2/jobs?per_page=100&page=1');
    await expect(gh.jobs('7', 1.5)).rejects.toThrow();
  });

  it('reads only the last attempts of a run with many, and fails when one can\'t be read', async () => {
    const { send, api: gh } = api(() => RUN);
    expect((await gh.attempts('7', 40)).map(a => a.attempt)).toEqual([39, 38, 37, 36, 35, 34, 33, 32, 31, 30]);
    expect(send).toHaveBeenCalledTimes(10);
    await expect(api(() => { throw new ForgeError('offline', 'x'); }).api.attempts('7', 2)).rejects.toThrow(ForgeError);
  });

  it('reads a log, reruns and cancels', async () => {
    const { send, api: gh } = api(() => 'text');
    expect(await gh.log('5')).toBe('text');
    const [run] = (await api(() => ({ workflow_runs: [RUN] })).api.listRuns({})).runs;
    await gh.rerun(run, 'failed');
    await gh.rerun(run, 'all');
    await gh.cancel('7');
    expect(send.mock.calls.map(([r]) => `${r.method} ${r.path}`)).toEqual([
      'GET /repos/o/r/actions/jobs/5/logs', 'POST /repos/o/r/actions/runs/7/rerun-failed-jobs',
      'POST /repos/o/r/actions/runs/7/rerun', 'POST /repos/o/r/actions/runs/7/cancel',
    ]);
  });

  it('runs one job again, which it can\'t cancel', async () => {
    const { send, api: gh } = api(() => ({}));
    await gh.changeJob('5', 'rerun');
    await expect(gh.changeJob('5', 'cancel')).rejects.toThrow();
    await expect(gh.changeJob('5', 'start')).rejects.toThrow();
    await expect(gh.changeJob('../5', 'rerun')).rejects.toThrow();
    expect(send.mock.calls.map(([r]) => `${r.method} ${r.path}`)).toEqual(['POST /repos/o/r/actions/jobs/5/rerun']);
  });

  it('tells a skipped job from a canceled one', async () => {
    const jobs = ['skipped', 'cancelled', 'success'].map((conclusion, id) => ({ id, name: `j${id}`, status: 'completed', conclusion, html_url: '' }));
    expect((await api(() => ({ jobs })).api.jobs('7')).map(job => job.skipped)).toEqual([true, undefined, undefined]);
  });

  it('knows which jobs can be run again', async () => {
    const jobs = [['completed', 'success'], ['completed', 'failure'], ['completed', 'cancelled'], ['completed', 'skipped'], ['in_progress', null], ['queued', null], ['completed', 'action_required']]
      .map(([status, conclusion], id) => ({ id, name: 'j', status, conclusion, html_url: '' }));
    expect((await api(() => ({ jobs })).api.jobs('7')).map(job => job.offers)).toEqual(['rerun', 'rerun', 'rerun', undefined, undefined, undefined, undefined]);
  });

  it('knows whether the user may run pipelines again', async () => {
    const may = async (repo: unknown) => {
      const { send, api: gh } = api(() => repo as object);
      const answer = await gh.mayChange();
      expect(send.mock.calls.map(([r]) => r.path)).toEqual(['/repos/o/r']);
      return answer;
    };
    expect([await may({ permissions: { push: true } }), await may({ permissions: { push: false } }), await may({ permissions: { push: true }, archived: true }), await may({})])
      .toEqual([true, false, false, false]);
  });

  it('refuses an id that is not a number before it asks', async () => {
    const { send, api: gh } = api(() => ({}));
    for (const id of ['', '../1', '1?x', '-1']) {
      await expect(gh.jobs(id)).rejects.toThrow();
      await expect(gh.log(id)).rejects.toThrow();
      await expect(gh.cancel(id)).rejects.toThrow();
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('lists only a few of the latest, and tells whether there are more', async () => {
    const { send, api: gh } = api(() => ({ workflow_runs: Array.from({ length: 20 }, () => RUN) }));
    expect((await gh.listRuns({ few: true })).hasMore).toBe(true);
    expect(send.mock.calls[0][0].path).toBe('/repos/o/r/actions/runs?per_page=20&page=1');
  });

  it('finds runs by ref, pull request and state', async () => {
    const { send, api: gh } = api(() => ({ workflow_runs: [] }));
    const matches = (filter: Partial<RunsFilter>) => gh.queriesFor({ refs: [], requestsOnly: false, states: [], ...filter }).map(q => q.match);
    expect(matches({ refs: ['main', 'dev'] })).toEqual([{ branch: 'main' }, { branch: 'dev' }]);
    expect(matches({ refs: ['main'], requestsOnly: true })).toEqual([{ branch: 'main', event: 'pull_request' }]);
    expect(matches({ requestsOnly: true, states: ['running'] })).toEqual([{ event: 'pull_request', status: 'in_progress' }]);
    expect(matches({ states: ['failed'] })).toEqual([{ status: 'failure' }, { status: 'timed_out' }, { status: 'startup_failure' }]);
    await gh.listRuns({ page: 2, match: { branch: 'a&b' } });
    expect(send.mock.calls[0][0].path).toBe('/repos/o/r/actions/runs?per_page=50&page=2&branch=a%26b');
  });
});
