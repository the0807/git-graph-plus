import { cleanJobLog } from '../pipelines/job-log';
import { goesOn, isActive } from '../pipelines/status';
import type { JobLogText, PipelineApi, PipelineJob, PipelineRun } from '../pipelines/types';

const MAX_RUNS = 50;
/** A log can take 2 MB. */
const MAX_LOGS = 8;

function keep<T>(cache: Map<string, T>, key: string, value: T, max: number): void {
  cache.delete(key);
  cache.set(key, value);
  for (const oldest of cache.keys()) {
    if (cache.size <= max) break;
    cache.delete(oldest);
  }
}

/** The jobs and logs the tab showed. Those that have ended don't change, so
 *  they are asked for once. */
export class PipelineDetails {
  private readonly jobsOf = new Map<string, PipelineJob[]>();
  private readonly logs = new Map<string, JobLogText>();
  /** Jobs known to have ended. */
  private readonly ended = new Set<string>();

  /** `project` tells the runs of one repository from another's; `run` is what
   *  the list has of it. */
  async jobs(api: PipelineApi, project: string, runId: string, run: PipelineRun | undefined): Promise<PipelineJob[]> {
    // The times change when it runs again, also when someone else has it do so.
    const key = run?.finishedAt ? `${project}#${runId}#${run.startedAt}#${run.finishedAt}` : null;
    const kept = key && this.jobsOf.get(key);
    if (kept) return kept;
    const jobs = await api.jobs(runId);
    for (const job of jobs) {
      if (!isActive(job.state)) this.ended.add(`${project}#${job.id}`);
    }
    if (key && !jobs.some(goesOn)) keep(this.jobsOf, key, jobs, MAX_RUNS);
    return jobs;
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

  /** A run starts again, though the list may still show how it ended. */
  forget(project: string, runId: string): void {
    for (const key of this.jobsOf.keys()) {
      if (key.startsWith(`${project}#${runId}#`)) this.jobsOf.delete(key);
    }
  }
}
