import { goesOn } from '../../../../src/pipelines/status';
import type { ForgeErrorKind, JobGraph, JobLogText, PipelineJob, RunAttempt } from '../../../../src/pipelines/types';
import { pipelineStore } from '../stores/pipelines.svelte';
import { requestFromHost, type HostRequest } from './host-request';

// Longer than the host's own limits, which cover several requests.
const JOBS_TIMEOUT_MS = 120_000;
const LOG_TIMEOUT_MS = 180_000;

/** The jobs of one pipeline run, and the log of the one shown. */
export class RunDetail {
  /** Null until the first answer. */
  jobs = $state.raw<PipelineJob[] | null>(null);
  /** What the jobs wait for; null where that isn't known. */
  graph = $state.raw<JobGraph | null>(null);
  /** Only with a login can the host tell that. */
  needsLogin = $state(false);
  /** Why the last look for the jobs failed. */
  jobsFailed = $state<ForgeErrorKind | null>(null);
  /** The job `found`, `problem` and `logRequest` are of. */
  private logOf = $state<string | null>(null);
  private found = $state.raw<JobLogText | null>(null);
  private problem = $state<ForgeErrorKind | null>(null);
  loadingLog = $state(false);

  /** The job whose log is shown: the picked one, also under the new id it gets
   *  when it runs again. */
  readonly job = $derived.by(() => {
    const jobs = this.jobs ?? [];
    const { picked } = this;
    if (!picked) return null;
    const earlier = picked.earlier && jobs.flatMap(job => job.earlier ?? []).find(job => job.id === picked.id);
    return earlier || (jobs.find(job => job.id === picked.id) ?? jobs.find(job => job.name === picked.name) ?? null);
  });
  /** Of the job shown: what is left of another's is none of it. */
  readonly log = $derived(this.job && this.job.id === this.logOf ? this.found : null);
  readonly logFailed = $derived(this.job && this.job.id === this.logOf ? this.problem : null);
  /** Whether a job goes on by itself. */
  readonly active = $derived(this.jobs?.some(goesOn) ?? false);

  /** `jobs` and `graph` as they came: the diagram isn't drawn again for the same. */
  private shown = '';
  private jobsRequest = $state.raw<HostRequest<unknown> | null>(null);
  private logRequest: HostRequest<unknown> | null = null;

  constructor(private readonly remote: string, private readonly runId: string) {}

  /** In the store, to be shown again when the view is back. */
  private get picked() {
    const { pickedJob } = pipelineStore;
    return pickedJob?.remote === this.remote && pickedJob.runId === this.runId ? pickedJob : null;
  }

  /** The earlier attempt shown; null for the latest. */
  get attempt(): RunAttempt | null {
    const { pickedAttempt } = pipelineStore;
    return pickedAttempt?.remote === this.remote && pickedAttempt.runId === this.runId ? pickedAttempt.attempt : null;
  }

  showAttempt(attempt: RunAttempt | null): void {
    pipelineStore.pickedAttempt = attempt && { remote: this.remote, runId: this.runId, attempt };
    pipelineStore.pickedJob = null;
    this.jobs = null;
    this.graph = null;
    this.shown = '';
    this.jobsFailed = null;
    this.dropLog();
    this.loadJobs();
  }

  pick(jobId: string): void {
    const of = this.jobs?.find(({ id, earlier }) => id === jobId || earlier?.some(job => job.id === jobId));
    pipelineStore.pickedJob = { remote: this.remote, runId: this.runId, id: jobId, name: of?.name, earlier: of !== undefined && of.id !== jobId };
  }

  /** Show no job, until the user picks one. */
  close(): void {
    if (this.picked) pipelineStore.pickedJob = null;
  }

  get loadingJobs(): boolean {
    return this.jobsRequest !== null;
  }

  loadJobs(waitForGraph = false): void {
    this.jobsRequest?.cancel();
    const attempt = this.attempt?.attempt;
    const request = requestFromHost('pipelineJobs', requestId => ({ type: 'getPipelineJobs', payload: { requestId, remote: this.remote, runId: this.runId, ...(attempt !== undefined && { attempt }), ...(waitForGraph && { waitForGraph }) } }), JOBS_TIMEOUT_MS);
    this.jobsRequest = request;
    request.promise.then(({ jobs, graph, graphPending, needsLogin, failed }) => {
      this.jobsRequest = null;
      this.jobsFailed = failed ?? null;
      if (failed) return;
      this.needsLogin = needsLogin ?? false;
      const text = JSON.stringify([jobs, graph]);
      if (text !== this.shown) {
        this.shown = text;
        this.jobs = jobs;
        this.graph = graph;
      }
      // Under its new id, if it ran again.
      if (this.job && this.job.id !== this.picked?.id) this.pick(this.job.id);
      // The jobs came first: what they wait for, as soon as it is there.
      if (graphPending) this.loadJobs(true);
    }, () => {
      // No answer in time, as from a host out of reach.
      this.jobsRequest = null;
      this.jobsFailed = 'offline';
    });
  }

  /** Load the log of a job; what is here of the same one stays until then. */
  loadLog(jobId: string): void {
    if (this.logOf !== jobId) this.dropLog();
    this.logRequest?.cancel();
    this.logOf = jobId;
    const request = requestFromHost('jobLog', requestId => ({ type: 'getJobLog', payload: { requestId, remote: this.remote, jobId } }), LOG_TIMEOUT_MS);
    this.logRequest = request;
    this.loadingLog = true;
    const settle = (log: JobLogText | null, failed: ForgeErrorKind | null) => {
      this.logRequest = null;
      this.loadingLog = false;
      this.problem = failed;
      if (log) this.found = log;
    };
    request.promise.then(({ log, failed }) => settle(log, failed ?? null), () => settle(null, 'offline'));
  }

  /** The job shown has no log to load. */
  dropLog(): void {
    this.logRequest?.cancel();
    this.logRequest = null;
    this.logOf = null;
    this.found = null;
    this.problem = null;
    this.loadingLog = false;
  }

  cancel(): void {
    this.jobsRequest?.cancel();
    this.logRequest?.cancel();
  }
}
