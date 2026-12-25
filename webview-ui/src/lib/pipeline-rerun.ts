import { isActive } from '../../../src/pipelines/status';
import type { PipelineForge, PipelineRun, RerunScope } from '../../../src/pipelines/types';

/** How a run with `failed` failed jobs can be run again, the default first.
 *  GitLab runs all jobs only as a new pipeline of the ref, which a merge
 *  request's has not. */
export function rerunScopes(forge: PipelineForge, run: PipelineRun, failed: number): RerunScope[] {
  if (isActive(run.state)) return [];
  const all = forge === 'github' || run.refKind !== 'request';
  return [...(failed > 0 ? ['failed' as const] : []), ...(all ? ['all' as const] : [])];
}
