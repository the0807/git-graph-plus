import { failedJobs, goesOn } from '../../../../src/pipelines/status';
import type { ForgeErrorKind, JobLogText, PipelineJob, RunAttempt } from '../../../../src/pipelines/types';
import { pipelineStore } from '../stores/pipelines.svelte';
import { requestFromHost, type HostRequest } from './host-request';

// Longer than the host's own limits, which cover several requests.
const JOBS_TIMEOUT_MS = 120_000;
const LOG_TIMEOUT_MS = 180_000;

/** The jobs of one pipeline run, and the log of the one shown. */
export class RunDetail {
  /** Null until the first answer. */
  jobs = $state.raw<PipelineJob[] | null>(null);
  /** Why the last look for the jobs failed. */
  jobsFailed = $state<ForgeErrorKind | null>(null);
  log = $state.raw<JobLogText | null>(null);
  logFailed = $state<ForgeErrorKind | null>(null);
  loadingLog = $state(false);

  /** The job shown: the picked one, also under the new id it gets when it runs
   *  again, else the one that needs a look, which is then stayed with. */
  readonly job = $derived.by(() => {
    const jobs = this.jobs ?? [];
    const { picked } = this;
    const earlier = picked?.earlier && jobs.flatMap(job => job.earlier ?? []).find(job => job.id === picked.id);
    return earlier || (jobs.find(job => job.id === picked?.id) ?? jobs.find(job => job.name === picked?.name)
      ?? failedJobs(jobs)[0] ?? jobs.find(job => job.state === 'running') ?? jobs.at(0) ?? null);
  });
  /** Whether a job goes on by itself. */
  readonly active = $derived(this.jobs?.some(goesOn) ?? false);

  private jobsRequest = $state.raw<HostRequest<unknown> | null>(null);
  private logRequest: HostRequest<unknown> | null = null;
  /** The job `log` and `logRequest` are of. */
  private logOf: string | null = null;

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
    this.jobsFailed = null;
    this.dropLog();
    this.loadJobs();
  }

  pick(jobId: string): void {
    const of = this.jobs?.find(({ id, earlier }) => id === jobId || earlier?.some(job => job.id === jobId));
    pipelineStore.pickedJob = { remote: this.remote, runId: this.runId, id: jobId, name: of?.name, earlier: of !== undefined && of.id !== jobId };
  }

  /** Stay with the job shown once it has started, however it and the others end:
   *  its log may be being read. */
  private stay(): void {
    const { job } = this;
    if (job && job.state !== 'pending' && job.id !== this.picked?.id) this.pick(job.id);
  }

  get loadingJobs(): boolean {
    return this.jobsRequest !== null;
  }

  loadJobs(): void {
    this.jobsRequest?.cancel();
    const attempt = this.attempt?.attempt;
    const request = requestFromHost('pipelineJobs', requestId => ({ type: 'getPipelineJobs', payload: { requestId, remote: this.remote, runId: this.runId, ...(attempt !== undefined && { attempt }) } }), JOBS_TIMEOUT_MS);
    this.jobsRequest = request;
    request.promise.then(({ jobs, failed }) => {
      this.jobsRequest = null;
      this.jobsFailed = failed ?? null;
      if (failed) return;
      this.jobs = jobs;
      this.stay();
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
      this.logFailed = failed;
      if (log) this.log = log;
    };
    request.promise.then(({ log, failed }) => settle(log, failed ?? null), () => settle(null, 'offline'));
  }

  /** The job shown has no log to load. */
  dropLog(): void {
    this.logRequest?.cancel();
    this.logRequest = null;
    this.logOf = null;
    this.log = null;
    this.logFailed = null;
    this.loadingLog = false;
  }

  cancel(): void {
    this.jobsRequest?.cancel();
    this.logRequest?.cancel();
  }
}
