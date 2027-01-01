import { namePattern } from './name-pattern';
import { inlineCalled } from './reusable-workflows';
import type { JobGraph, JobNode, PipelineJob } from './types';
import type { Workflow } from './workflow-file';

/** GitHub's times are to the second. */
const CLOCK_MS = 2000;

/** Whether a job was there before one it needs had ended: then the file isn't
 *  the one that ran. */
function tooEarly(job: PipelineJob, need: PipelineJob): boolean {
  if (job.skipped || need.skipped || !job.queuedAt || !need.finishedAt) return false;
  return Date.parse(job.queuedAt) + CLOCK_MS < Date.parse(need.finishedAt);
}

/**
 * What the jobs of a run wait for, by its workflow file. Null unless each job
 * is found in the file, and only once: no line is better than a wrong one.
 * `over`: no job can still come.
 */
export function buildJobGraph(workflow: Workflow, listed: readonly PipelineJob[], over: boolean): JobGraph | null {
  const inlined = inlineCalled(workflow, listed);
  if (!inlined) return null;
  const { jobs, replaced } = inlined;
  const patterns = [...jobs].filter(([, job]) => !job.gone).map(([id, job]) => ({ id, ...namePattern(job.name, job.matrix, job.uses !== undefined) }));
  const jobsOf = new Map<string, PipelineJob[]>();
  for (const job of listed) {
    if (replaced.has(job.name)) continue;
    const fitting = patterns.filter(pattern => pattern.matches(job.name));
    const literal = fitting.filter(pattern => pattern.literal);
    const best = literal.length > 0 ? literal : fitting;
    const most = Math.max(...best.map(pattern => pattern.fixed));
    const [found, other] = best.filter(pattern => pattern.fixed === most);
    if (!found || other) return null;
    const jobs = jobsOf.get(found.id);
    if (jobs) jobs.push(job);
    else jobsOf.set(found.id, [job]);
  }

  // One that runs once can't be two jobs: one of them has another's name.
  for (const [id, { matrix, uses }] of jobs) if (!matrix && uses === undefined && (jobsOf.get(id)?.length ?? 0) > 1) return null;

  const isThere = (id: string) => jobsOf.has(id) || jobs.get(id)!.gone || !over;
  const standIns = new Map<string, string[]>();
  /** A job that never came gives its place to what it needs. */
  const placeOf = (id: string): string[] => {
    const known = standIns.get(id);
    if (known) return known;
    const ids = isThere(id) ? [id] : [...new Set(jobs.get(id)!.needs.flatMap(placeOf))];
    standIns.set(id, ids);
    return ids;
  };
  const nodes = [...jobs].filter(([id]) => isThere(id)).map(([id, job]): JobNode => {
    const own = jobsOf.get(id);
    return {
      id, title: job.title, jobIds: own?.map(({ id }) => id) ?? [],
      ...(!own && { unlisted: { name: job.title, skipped: job.gone } }),
      needs: [...new Set(job.needs.flatMap(placeOf))],
      ...(job.mayFail && { mayFail: true as const }),
      ...(job.matrix && { matrix: true as const }),
      ...((own ? job.uses !== undefined && own.every(({ skipped }) => skipped) : job.gone) && { skippedCall: true as const }),
    };
  });
  for (const { id, needs } of nodes) {
    for (const job of jobsOf.get(id) ?? []) {
      if (needs.some(need => jobsOf.get(need)?.some(other => tooEarly(job, other)))) return null;
    }
  }
  return { nodes };
}
