import { cleanJobLog } from '../pipelines/job-log';
import { ForgeError } from '../pipelines/http';
import { buildJobGraph } from '../pipelines/job-graph';
import { goesOn, isActive } from '../pipelines/status';
import type { JobGraph, JobLogText, JobRelations, PipelineApi, PipelineJob, PipelineRun, RunAttempt, RunJobs } from '../pipelines/types';
import { logWarning } from '../utils/log';

const MAX_RUNS = 50;
/** A log can take 2 MB. */
const MAX_LOGS = 8;
/** How long the jobs wait for what they depend on: it comes with them mostly,
 *  and the diagram changes its look when it comes later. */
const RELATIONS_WAIT_MS = 2000;

function keep<T>(cache: Map<string, T>, key: string, value: T, max: number): void {
  cache.delete(key);
  cache.set(key, value);
  for (const oldest of cache.keys()) {
    if (cache.size <= max) break;
    cache.delete(oldest);
  }
}

export interface JobsQuery {
  /** An earlier one. */
  attempt?: number;
  waitForGraph?: boolean;
}

function inTime<T>(asked: Promise<T>): Promise<T | 'late'> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve('late'), RELATIONS_WAIT_MS);
    asked.finally(() => clearTimeout(timer)).then(resolve, reject);
  });
}

/** GitHub doesn't tell which jobs may fail: the workflow file does, and so does
 *  a failed job in a run that passed. */
function withAllowed(jobs: PipelineJob[], run: PipelineRun | undefined, attempt: number | undefined, graph: JobGraph | null = null): PipelineJob[] {
  const passed = attempt === undefined && run?.state === 'passed' && !jobs.some(job => isActive(job.state));
  const ids = new Set(graph?.nodes.filter(node => node.mayFail).flatMap(node => node.jobIds));
  return jobs.map(job => (job.state === 'failed' && (passed || ids.has(job.id)) ? { ...job, allowFailure: true } : job));
}

/** The jobs and logs the tab showed. Those that have ended don't change, so
 *  they are asked for once. */
export class PipelineDetails {
  private readonly jobsOf = new Map<string, PipelineJob[]>();
  /** What the jobs of a run wait for, which doesn't change. */
  private readonly relationsOf = new Map<string, Promise<JobRelations | null>>();
  private readonly attemptsOf = new Map<string, RunAttempt[]>();
  private readonly logs = new Map<string, JobLogText>();
  /** Jobs known to have ended. */
  private readonly ended = new Set<string>();

  /** `project` tells the runs of one repository from another's; `run` is what
   *  the list has of it. Without `waitForGraph` the jobs may come before what
   *  they wait for. */
  async jobs(api: PipelineApi, project: string, runId: string, run: PipelineRun | undefined, { attempt, waitForGraph = false }: JobsQuery = {}): Promise<RunJobs> {
    // At the same time: each takes a while.
    const listing = this.listJobs(api, project, runId, run, attempt);
    const asked = this.relations(api, project, runId);
    const jobs = await listing;
    const found = await (waitForGraph ? asked : inTime(asked));
    if (found === 'late') return { jobs, graph: null, graphPending: true };
    if (!found) return { jobs: withAllowed(jobs, run, attempt), graph: null };
    if ('needsLogin' in found) return { jobs: withAllowed(jobs, run, attempt), graph: null, needsLogin: true };
    if ('needs' in found) return { jobs: jobs.map(job => (Object.hasOwn(found.needs, job.name) ? { ...job, needs: found.needs[job.name] } : job)), graph: null };
    const over = attempt !== undefined || !(run && isActive(run.state)) && !jobs.some(job => isActive(job.state));
    const graph = buildJobGraph(found.workflow, jobs, over);
    return { jobs: withAllowed(jobs, run, attempt, graph), graph };
  }

  /** Never fails: the jobs are shown without it. */
  private relations(api: PipelineApi, project: string, runId: string): Promise<JobRelations | null> {
    const key = `${project}#${runId}`;
    const kept = this.relationsOf.get(key);
    if (kept) return kept;
    const asked = api.relations(runId).catch((err: unknown) => {
      logWarning('reading what the jobs wait for failed', err);
      // The others may pass.
      if (!(err instanceof ForgeError && (err.kind === 'not-found' || err.kind === 'forbidden')) && this.relationsOf.get(key) === asked) this.relationsOf.delete(key);
      return null;
    });
    keep(this.relationsOf, key, asked, MAX_RUNS);
    return asked;
  }

  private async listJobs(api: PipelineApi, project: string, runId: string, run: PipelineRun | undefined, attempt: number | undefined): Promise<PipelineJob[]> {
    // The times change when it runs again, also when someone else has it do so.
    // An earlier attempt is over for good.
    const key = attempt !== undefined ? `${project}#${runId}#attempt ${attempt}` : run?.finishedAt ? `${project}#${runId}#${run.startedAt}#${run.finishedAt}` : null;
    const kept = key && this.jobsOf.get(key);
    if (kept) return kept;
    const jobs = await api.jobs(runId, attempt);
    for (const job of jobs.flatMap(job => [job, ...(job.earlier ?? [])])) {
      if (!isActive(job.state)) this.ended.add(`${project}#${job.id}`);
    }
    if (key && !jobs.some(goesOn)) keep(this.jobsOf, key, jobs, MAX_RUNS);
    return jobs;
  }

  /** The attempts of a run before `latest`, which don't change. */
  async attempts(api: PipelineApi, project: string, runId: string, latest: number): Promise<RunAttempt[]> {
    const key = `${project}#${runId}#${latest}`;
    const kept = this.attemptsOf.get(key);
    if (kept) return kept;
    const attempts = await api.attempts(runId, latest);
    keep(this.attemptsOf, key, attempts, MAX_RUNS);
    return attempts;
  }

  async log(api: PipelineApi, project: string, jobId: string): Promise<JobLogText> {
    const key = `${project}#${jobId}`;
    const kept = this.logs.get(key);
    if (kept) return kept;
    // Before the request: a job that ends meanwhile may still lack its last lines.
    const ended = this.ended.has(key);
    const log = cleanJobLog(await api.log(jobId));
    if (ended) keep(this.logs, key, log, MAX_LOGS);
    return log;
  }

  /** Another login may read more of what the jobs wait for. */
  onLogin(): void {
    this.relationsOf.clear();
  }

  /** A run starts again, though the list may still show how it ended. */
  forget(project: string, runId: string): void {
    for (const key of this.jobsOf.keys()) {
      if (key.startsWith(`${project}#${runId}#`)) this.jobsOf.delete(key);
    }
  }
}
