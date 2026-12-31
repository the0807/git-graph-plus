import { isActive } from '../../../src/pipelines/status';
import type { JobAction, PipelineForge, PipelineJob, PipelineRun, RerunScope } from '../../../src/pipelines/types';

/** How a run with `failed` failed jobs can be run again, the default first.
 *  GitLab runs all jobs only as a new pipeline of the ref, which a merge
 *  request's has not. */
export function rerunScopes(forge: PipelineForge, run: PipelineRun, failed: number): RerunScope[] {
  if (isActive(run.state)) return [];
  const all = forge === 'github' || run.refKind !== 'request';
  return [...(failed > 0 ? ['failed' as const] : []), ...(all ? ['all' as const] : [])];
}

/** What can be done with one job of a run. GitHub runs one again only once the
 *  whole run has ended. */
export function jobAction(forge: PipelineForge, run: PipelineRun, { offers }: Pick<PipelineJob, 'offers'>): JobAction | null {
  return offers === undefined || (forge === 'github' && isActive(run.state)) ? null : offers;
}

export const ACTION_ICONS = { rerun: 'debug-restart', cancel: 'debug-stop', start: 'play' } as const satisfies Record<JobAction, string>;

/** Those above a run; a manual job is started from its row, or in place of its log. */
export type HeaderAction = Exclude<JobAction, 'start'>;

/** What an action is done to; also part of its strings' keys. */
export type ActionTarget = 'Pipeline' | 'Job';

/** The buttons above a run: what can be done with it, and with the job shown.
 *  On GitLab a job can run again while its pipeline can still be canceled. */
export function headerActions(forge: PipelineForge, run: PipelineRun, scopes: readonly RerunScope[], job: Pick<PipelineJob, 'offers'> | null): { action: HeaderAction; targets: ActionTarget[] }[] {
  const ofRun = isActive(run.state) ? 'cancel' : scopes.length > 0 ? 'rerun' : null;
  const ofJob = job && jobAction(forge, run, job);
  return (['cancel', 'rerun'] as const)
    .map(action => ({ action, targets: [...(ofRun === action ? ['Pipeline' as const] : []), ...(ofJob === action ? ['Job' as const] : [])] }))
    .filter(({ targets }) => targets.length > 0);
}
