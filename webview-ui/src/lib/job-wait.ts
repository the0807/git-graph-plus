import { isActive } from '../../../src/pipelines/status';
import type { PipelineForge, PipelineJob } from '../../../src/pipelines/types';
import type { I18nKey } from './i18n/index.svelte';

/** Whether a job ended without a runner, so that it can have no log. GitHub
 *  gives such a one a start too, but no steps. */
export const neverRan = (job: PipelineJob, forge: PipelineForge): boolean =>
  job.skipped === true || (job.state === 'canceled' && (job.startedAt === null || (forge === 'github' && job.steps.length === 0)));

/** Whether a job of GitLab waits for others: those it needs, else the stages
 *  before its own. Not one for a later time, say. */
function waitsForJobs(job: PipelineJob, jobs: readonly PipelineJob[]): boolean {
  const before = job.needs ? jobs.filter(({ name }) => job.needs!.includes(name)) : jobs.slice(0, Math.max(0, jobs.findIndex(({ stage }) => stage === job.stage)));
  return before.some(({ state }) => isActive(state));
}

/** What a pending job waits for. */
export function waitText(job: PipelineJob, jobs: readonly PipelineJob[]): I18nKey {
  if (job.queuedAt) return 'pipelines.waitsForRunner';
  return waitsForJobs(job, jobs) ? 'pipelines.waitsForJobs' : 'pipelines.notStarted';
}
