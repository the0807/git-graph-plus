import { assertId, FEW_RUNS, matchQuery, readAllPages, RUNS_PER_PAGE } from './api-pages';
import { askCommits, GRAPHQL_PATH, quoted } from './graphql';
import { readNeeds } from './gitlab-needs';
import { ForgeError } from './http';
import { searchQueries } from './run-search';
import { gitlabState, isActive } from './status';
import type { IsTag, JobAction, PipelineApi, PipelineJob, PipelineRun, PipelineState, Project, RunsQuery, Send } from './types';

/** The fields we read of a pipeline. */
interface Pipeline {
  id: number;
  name?: string | null;
  status: string;
  ref: string;
  sha: string;
  created_at: string;
  updated_at: string;
  web_url: string;
}

interface Job {
  id: number;
  name: string;
  stage: string;
  status: string;
  allow_failure?: boolean;
  started_at?: string | null;
  finished_at?: string | null;
  /** In seconds; until now for one that still waits, null before its turn. */
  queued_duration?: number | null;
  web_url: string;
  /** Only of a job that starts another pipeline; null until it did. */
  downstream_pipeline?: { web_url: string } | null;
}

/** A pipeline as GitLab's GraphQL API gives it. */
interface PipelineNode {
  /** `gid://gitlab/Ci::Pipeline/7` */
  id: string;
  status: string;
  ref: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/** A manual job, which may never be run, or a pipeline with only those left. */
const onHold = (status: string) => status === 'manual' && { onHold: 'manual' as const };

const toJob = (job: Job): PipelineJob => ({
  id: String(job.id),
  name: job.name,
  stage: job.stage,
  state: gitlabState(job.status),
  ...onHold(job.status),
  ...(job.status === 'skipped' && { skipped: true as const }),
  allowFailure: job.allow_failure ?? false,
  queuedAt: queuedAt(job),
  startedAt: job.started_at ?? null,
  finishedAt: job.finished_at ?? null,
  url: job.web_url,
  ...(job.downstream_pipeline !== undefined && { trigger: { url: job.downstream_pipeline?.web_url ?? null } }),
  steps: [],
});

/** The states GitLab retries, cancels or starts a job in. Not in others: a
 *  skipped one, one scheduled for later, one being canceled. */
const JOB_ACTIONS: Readonly<Record<string, JobAction>> = {
  manual: 'start',
  success: 'rerun', failed: 'rerun', canceled: 'rerun',
  created: 'cancel', waiting_for_resource: 'cancel', preparing: 'cancel', waiting_for_callback: 'cancel', pending: 'cancel', running: 'cancel',
};

const queuedAt = ({ started_at: startedAt, queued_duration: seconds }: Job) =>
  (seconds == null ? null : new Date((startedAt ? Date.parse(startedAt) : Date.now()) - seconds * 1000).toISOString());

/** gitlab.com refuses a query over a complexity of 200; this one takes 11 a commit. */
const COMMITS_PER_QUERY = 15;

/** What GitLab calls each action. */
const ACTION_PATHS = { rerun: 'retry', cancel: 'cancel', start: 'play' } as const satisfies Record<JobAction, string>;

/** The ref a merge request's pipeline runs on. */
const REQUEST_REF = /^refs\/merge-requests\/(\d+)\//;

/** The statuses of each state (see gitlabState), but for those that pass at once. */
const STATUSES: Readonly<Record<PipelineState, readonly string[]>> = {
  passed: ['success'],
  failed: ['failed'],
  running: ['running'],
  pending: ['pending', 'created', 'manual', 'scheduled', 'waiting_for_resource'],
  canceled: ['canceled', 'skipped'],
};

const projectPath = (project: Project) => `/projects/${encodeURIComponent(project.path)}`;

/** Where a page of pipelines is: all, those of a commit, or those that match. */
export function gitlabRunsPath(project: Project, { page = 1, hash, match, few }: RunsQuery = {}): string {
  return `${projectPath(project)}/pipelines?per_page=${few ? FEW_RUNS : RUNS_PER_PAGE}&page=${page}${hash ? `&sha=${encodeURIComponent(hash)}` : ''}${matchQuery(match)}`;
}

/** The pipelines of each login without jobs that start another one: they never
 *  get any. */
const noTriggers = new WeakMap<Send, Set<string>>();

/** GitLab CI/CD. */
export function gitlabApi(project: Project, send: Send, isTag: IsTag): PipelineApi {
  const root = projectPath(project);
  const get = async <T>(path: string) => JSON.parse(await send({ method: 'GET', path: `${root}${path}` })) as T;

  const refOf = (ref: string, hash: string): Pick<PipelineRun, 'ref' | 'refKind'> => {
    const request = REQUEST_REF.exec(ref)?.[1];
    return request ? { ref: `!${request}`, refKind: 'request' } : { ref, refKind: isTag(ref, hash) ? 'tag' : 'branch' };
  };

  const toRun = (pipeline: Pipeline): PipelineRun => {
    const state = gitlabState(pipeline.status);
    return {
      id: String(pipeline.id),
      name: pipeline.name ?? '',
      number: String(pipeline.id),
      state,
      ...onHold(pipeline.status),
      ...refOf(pipeline.ref, pipeline.sha),
      hash: pipeline.sha,
      title: '',
      actor: '',
      startedAt: pipeline.created_at,
      finishedAt: isActive(state) ? null : pipeline.updated_at,
      url: pipeline.web_url,
      // One pipeline runs all of a ref's jobs, so a later one replaces it.
      workflow: '',
    };
  };

  /** The jobs of a pipeline that start another one. GitLab lists them apart. */
  async function readTriggers(id: string): Promise<Job[]> {
    const without = noTriggers.get(send) ?? new Set();
    noTriggers.set(send, without);
    const pipeline = `${project.path}#${id}`;
    if (without.has(pipeline)) return [];
    const found = await readAllPages(query => get<Job[]>(`/pipelines/${id}/bridges?${query}`)).catch((err: unknown) => {
      // An older server.
      if (err instanceof ForgeError && err.kind === 'not-found') return [];
      throw err;
    });
    if (found.length === 0) without.add(pipeline);
    return found.map(job => ({ ...job, downstream_pipeline: job.downstream_pipeline ?? null }));
  }

  return {
    async listRuns(query) {
      const pipelines = JSON.parse(await send({ method: 'GET', path: gitlabRunsPath(project, query) })) as Pipeline[];
      return { runs: pipelines.map(toRun), hasMore: pipelines.length === (query.few ? FEW_RUNS : RUNS_PER_PAGE) };
    },
    async runsOfCommits(hashes) {
      const found = await askCommits<{ nodes: PipelineNode[] }>(send, hashes, COMMITS_PER_QUERY, 'project',
        fields => `query { project(fullPath: ${quoted(project.path)}) {\n${fields}\n} }`,
        hash => `pipelines(sha: ${quoted(hash)}, first: 5) { nodes { id status ref createdAt finishedAt } }`);
      return found.flatMap(({ hash, value }) => value.nodes.map((node): PipelineRun => {
        const id = node.id.slice(node.id.lastIndexOf('/') + 1);
        const state = gitlabState(node.status.toLowerCase());
        return {
          id, name: '', number: id, state, ...onHold(node.status.toLowerCase()), ...refOf(node.ref ?? '', hash), hash, title: '', actor: '',
          startedAt: node.createdAt, finishedAt: isActive(state) ? null : node.finishedAt, url: `${project.webUrl}/-/pipelines/${id}`, workflow: '',
        };
      }));
    },
    queriesFor({ refs, requestsOnly, states }) {
      return searchQueries(refs.map(ref => ({ ref })), requestsOnly ? { source: 'merge_request_event' } : {}, states.flatMap(state => STATUSES[state]).map(status => ({ status })));
    },
    async jobs(runId) {
      const id = assertId(runId);
      const [own, triggers] = await Promise.all([readAllPages(query => get<Job[]>(`/pipelines/${id}/jobs?include_retried=true&${query}`)), readTriggers(id)]);
      const jobs = [...own, ...triggers].sort((a, b) => a.id - b.id);
      // A name is a job's own in its pipeline: others by it are the same one,
      // before it was retried. The ids follow the stages, but a retried job's
      // new one is past them all: it stays where it ran first.
      const byName = new Map<string, Job[]>();
      for (const job of jobs) byName.set(job.name, [job, ...(byName.get(job.name) ?? [])]);
      const stages = [...new Set(jobs.map(job => job.stage))];
      return stages.flatMap(stage => [...byName.values()].filter(([job]) => job.stage === stage)).map(([job, ...before]): PipelineJob => ({
        ...toJob(job),
        ...(job.status in JOB_ACTIONS && job.downstream_pipeline === undefined && { offers: JOB_ACTIONS[job.status] }),
        ...(before.length > 0 && { earlier: before.map(toJob) }),
      }));
    },
    async relations(runId) {
      const needs = await readNeeds(project, send, runId);
      return needs && { needs };
    },
    // Its jobs have them instead.
    attempts: () => Promise.resolve([]),
    log: async jobId => send({ method: 'GET', path: `${root}/jobs/${assertId(jobId)}/trace` }),
    async mayChange() {
      // Whoever may push, also through a group. REST tells only some of those.
      const query = `query { project(fullPath: ${quoted(project.path)}) { userPermissions { pushCode } } }`;
      const { data } = JSON.parse(await send({ method: 'POST', path: GRAPHQL_PATH, body: { query } })) as { data?: { project: { userPermissions: { pushCode: boolean } } | null } | null };
      if (!data?.project) throw new ForgeError('failed', 'The query failed');
      return data.project.userPermissions.pushCode;
    },
    async rerun(run, scope) {
      if (scope === 'failed') {
        await send({ method: 'POST', path: `${root}/pipelines/${assertId(run.id)}/retry` });
        return;
      }
      // GitLab can't run a whole pipeline again, only start a new one on a
      // branch or tag, which a merge request's pipeline has none of.
      if (run.refKind === 'request') throw new Error('A merge request pipeline can only retry its failed jobs');
      await send({ method: 'POST', path: `${root}/pipeline`, body: { ref: run.ref } });
    },
    async cancel(runId) {
      await send({ method: 'POST', path: `${root}/pipelines/${assertId(runId)}/cancel` });
    },
    async changeJob(jobId, action) {
      await send({ method: 'POST', path: `${root}/jobs/${assertId(jobId)}/${ACTION_PATHS[action]}` });
    },
  };
}
