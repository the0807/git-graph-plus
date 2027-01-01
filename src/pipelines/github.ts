import { assertId, FEW_RUNS, matchQuery, readAllPages, RUNS_PER_PAGE } from './api-pages';
import { askCommits, quoted } from './graphql';
import { readWorkflow, repoPath } from './github-workflow';
import { isGithubCloud } from './project';
import { searchQueries } from './run-search';
import { ForgeError } from './http';
import { githubState, isActive } from './status';
import type { IsTag, PipelineApi, PipelineJob, PipelineRun, PipelineState, Project, RunAttempt, RunsQuery, Send } from './types';

/** The fields we read of a workflow run. */
interface Run {
  id: number;
  name: string | null;
  run_number: number;
  status: string;
  conclusion: string | null;
  head_branch: string | null;
  head_sha: string;
  display_title: string;
  actor: { login: string } | null;
  run_started_at?: string;
  run_attempt?: number;
  created_at: string;
  updated_at: string;
  html_url: string;
  workflow_id: number;
  event?: string;
  /** Where the branch is: a fork for some pull requests; null once deleted. */
  head_repository?: { full_name: string } | null;
  repository?: { full_name: string };
}

interface Step {
  name: string;
  status: string;
  conclusion: string | null;
  started_at?: string | null;
  completed_at?: string | null;
}

interface Job extends Step {
  id: number;
  html_url: string | null;
  /** When it could start: for one that needs others, after those. */
  created_at?: string;
  steps?: Step[];
}

/** The fields we ask of a commit's check suite; other apps' have no run. */
interface Suite {
  status: string;
  conclusion: string | null;
  /** Null for a tag. */
  branch: { name: string } | null;
  workflowRun: { databaseId: number; runNumber: number; runAttempt?: number; event: string; url: string; createdAt: string; updatedAt: string; workflow: { name: string; databaseId: number } } | null;
}

/** It answers more too, but takes over 4 seconds for 100. */
const COMMITS_PER_QUERY = 40;
/** `runAttempt` is only in the cloud's schema: a server refuses the query. */
const suitesQuery = (cloud: boolean) =>
  `checkSuites(first: 50) { nodes { status conclusion branch { name } workflowRun { databaseId runNumber event ${cloud ? 'runAttempt ' : ''}url createdAt updatedAt workflow { name databaseId } } } }`;

/** Whether a run is of a pull request: `pull_request`, `pull_request_target`, ... */
const isRequest = (event = '') => event.startsWith('pull_request');

/** A skipped job has nothing to run again. */
const offers = ({ status, conclusion }: Job) => status === 'completed' && conclusion !== 'skipped' && conclusion !== 'action_required' && { offers: 'rerun' as const };

/** Waits for an approval; GitHub ends a run of a new contributor for that. */
const onHold = (status: string, conclusion: string | null | undefined) => (status === 'waiting' || conclusion === 'action_required') && { onHold: 'approval' as const };

/** Each takes a request, and a run can have 50. */
const MAX_EARLIER = 10;

function assertAttempt(attempt: number): number {
  if (!Number.isInteger(attempt) || attempt < 1) throw new Error('Not an attempt');
  return attempt;
}

/** Worth a word only for a run that ran again. */
const attemptOf = (attempt = 1) => attempt > 1 && { attempt };

const DAY_MS = 86_400_000;

/** When a run ended. GitHub says only when it last changed, which is months
 *  later once its logs are cleaned up (after a day at the earliest). */
function endOf(state: PipelineState, startedAt: string, updatedAt: string): string | null {
  return isActive(state) || Date.parse(updatedAt) - Date.parse(startedAt) > DAY_MS ? null : updatedAt;
}

const timed = (step: Step) => ({
  name: step.name,
  state: githubState(step.status, step.conclusion),
  startedAt: step.started_at ?? null,
  finishedAt: step.completed_at ?? null,
});

const actionsPath = (project: Project) => `${repoPath(project)}/actions`;

/** The statuses and conclusions of each state (see githubState), but for some
 *  that a whole run hardly ever has: each takes a request. */
const STATUSES: Readonly<Record<PipelineState, readonly string[]>> = {
  passed: ['success'],
  failed: ['failure', 'timed_out', 'startup_failure'],
  running: ['in_progress'],
  pending: ['queued', 'waiting', 'action_required'],
  canceled: ['cancelled', 'skipped'],
};

/** Where a page of runs is: all, those of a commit, or those that match. */
export function githubRunsPath(project: Project, { page = 1, hash, match, few }: RunsQuery = {}): string {
  return `${actionsPath(project)}/runs?per_page=${few ? FEW_RUNS : RUNS_PER_PAGE}&page=${page}${hash ? `&head_sha=${encodeURIComponent(hash)}` : ''}${matchQuery(match)}`;
}

/** GitHub Actions. */
export function githubApi(project: Project, send: Send, isTag: IsTag): PipelineApi {
  const actions = actionsPath(project);
  const get = async <T>(path: string) => JSON.parse(await send({ method: 'GET', path: `${actions}${path}` })) as T;
  const post = async (path: string) => { await send({ method: 'POST', path: `${actions}${path}` }); };

  const toRun = (run: Run): PipelineRun => {
    const state = githubState(run.status, run.conclusion);
    const branch = run.head_branch ?? '';
    const from = run.head_repository?.full_name;
    // A fork's `main` isn't ours.
    const fork = from !== undefined && from !== run.repository?.full_name ? from.split('/')[0] : null;
    const ref = fork !== null && branch ? `${fork}:${branch}` : branch;
    return {
      id: String(run.id),
      name: run.name ?? '',
      number: String(run.run_number),
      state,
      ...onHold(run.status, run.conclusion),
      ref,
      refKind: fork !== null || isRequest(run.event) ? 'request' : isTag(ref, run.head_sha) ? 'tag' : 'branch',
      hash: run.head_sha,
      title: run.display_title,
      actor: run.actor?.login ?? '',
      startedAt: run.run_started_at ?? run.created_at,
      finishedAt: endOf(state, run.run_started_at ?? run.created_at, run.updated_at),
      url: run.html_url,
      workflow: String(run.workflow_id),
      ...attemptOf(run.run_attempt),
    };
  };

  const suiteRuns = (hash: string, suites: readonly Suite[]) => suites.flatMap(({ status, conclusion, branch, workflowRun: run }): PipelineRun[] => {
    if (!run) return [];
    const state = githubState(status.toLowerCase(), conclusion?.toLowerCase());
    return [{
      id: String(run.databaseId), name: run.workflow.name, number: String(run.runNumber), state, ...onHold(status.toLowerCase(), conclusion?.toLowerCase()), ref: branch?.name ?? '', refKind: isRequest(run.event) ? 'request' : 'branch', hash, title: '', actor: '',
      // When a rerun started isn't told, so how long it took isn't known. Nor
      // whether it is one, on a server.
      startedAt: run.createdAt, finishedAt: run.runAttempt === 1 ? endOf(state, run.createdAt, run.updatedAt) : null, url: run.url, workflow: String(run.workflow.databaseId), ...attemptOf(run.runAttempt),
    }];
  });

  return {
    async runsOfCommits(hashes) {
      const [name, ...owner] = project.path.split('/').reverse();
      const found = await askCommits<{ checkSuites?: { nodes: Suite[] } }>(send, hashes, COMMITS_PER_QUERY, 'repository',
        fields => `query { repository(owner: ${quoted(owner.reverse().join('/'))}, name: ${quoted(name)}) {\n${fields}\n} }\nfragment Runs on Commit { ${suitesQuery(isGithubCloud(project.host))} }`,
        hash => `object(oid: ${quoted(hash)}) { ...Runs }`);
      return found.flatMap(({ hash, value }) => suiteRuns(hash, value.checkSuites?.nodes ?? []));
    },
    async listRuns(query) {
      const { workflow_runs: runs } = JSON.parse(await send({ method: 'GET', path: githubRunsPath(project, query) })) as { workflow_runs: Run[] };
      return { runs: runs.map(toRun), hasMore: runs.length === (query.few ? FEW_RUNS : RUNS_PER_PAGE) };
    },
    queriesFor({ refs, requestsOnly, states }) {
      return searchQueries(refs.map(branch => ({ branch })), requestsOnly ? { event: 'pull_request' } : {}, states.flatMap(state => STATUSES[state]).map(status => ({ status })));
    },
    async jobs(runId, attempt) {
      const path = `/runs/${assertId(runId)}${attempt === undefined ? '' : `/attempts/${assertAttempt(attempt)}`}`;
      const jobs = await readAllPages(async query => (await get<{ jobs: Job[] }>(`${path}/jobs?${query}`)).jobs);
      return jobs.map((job): PipelineJob => ({
        ...timed(job), ...onHold(job.status, job.conclusion), ...offers(job), ...(job.conclusion === 'skipped' && { skipped: true as const }), id: String(job.id), stage: null, allowFailure: false, queuedAt: job.created_at ?? null, url: job.html_url ?? '', steps: (job.steps ?? []).map(timed),
      }));
    },
    async relations(runId) {
      const workflow = await readWorkflow(project, send, runId);
      return workflow === 'needs-login' ? { needsLogin: true } : workflow && { workflow };
    },
    async attempts(runId, latest) {
      const id = assertId(runId);
      const last = assertAttempt(latest) - 1;
      const numbers = Array.from({ length: Math.min(last, MAX_EARLIER) }, (_, i) => last - i);
      const found = await Promise.all(numbers.map(attempt => get<Run>(`/runs/${id}/attempts/${attempt}`).then((run): RunAttempt => {
        const state = githubState(run.status, run.conclusion);
        const startedAt = run.run_started_at ?? run.created_at;
        return { attempt, state, startedAt, finishedAt: endOf(state, startedAt, run.updated_at), url: `${run.html_url}/attempts/${attempt}` };
      }).catch((err: unknown) => {
        // GitHub keeps them for a time only.
        if (err instanceof ForgeError && err.kind === 'not-found') return null;
        throw err;
      })));
      return found.filter(attempt => attempt !== null);
    },
    log: async jobId => send({ method: 'GET', path: `${actions}/jobs/${assertId(jobId)}/logs` }),
    async mayChange() {
      const { permissions, archived } = JSON.parse(await send({ method: 'GET', path: repoPath(project) })) as { permissions?: { push?: boolean }; archived?: boolean };
      return permissions?.push === true && !archived;
    },
    rerun: async (run, scope) => post(`/runs/${assertId(run.id)}/${scope === 'failed' ? 'rerun-failed-jobs' : 'rerun'}`),
    cancel: async runId => post(`/runs/${assertId(runId)}/cancel`),
    async changeJob(jobId, action) {
      if (action !== 'rerun') throw new Error('GitHub can only run a job again');
      await post(`/jobs/${assertId(jobId)}/rerun`);
    },
  };
}
