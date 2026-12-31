import type { PipelineJob, PipelineRun, PipelineState } from './types';

const GITHUB_CONCLUSIONS: Readonly<Record<string, PipelineState>> = {
  success: 'passed',
  neutral: 'passed',
  failure: 'failed',
  timed_out: 'failed',
  startup_failure: 'failed',
  cancelled: 'canceled',
  skipped: 'canceled',
  stale: 'canceled',
};

/** The state of a GitHub run, job or step. A status unknown here is not over yet. */
export function githubState(status: string, conclusion: string | null | undefined): PipelineState {
  if (status === 'completed') return GITHUB_CONCLUSIONS[conclusion ?? ''] ?? 'pending';
  return status === 'in_progress' ? 'running' : 'pending';
}

const GITLAB_STATES: Readonly<Record<string, PipelineState>> = {
  success: 'passed',
  failed: 'failed',
  canceled: 'canceled',
  skipped: 'canceled',
  running: 'running',
  canceling: 'running',
};

/** The state of a GitLab pipeline or job. */
export function gitlabState(status: string): PipelineState {
  return GITLAB_STATES[status] ?? 'pending';
}

export function isActive(state: PipelineState): boolean {
  return state === 'running' || state === 'pending';
}

/** Active, and not waiting for somebody to act. */
export function goesOn({ state, onHold }: Pick<PipelineRun | PipelineJob, 'state' | 'onHold'>): boolean {
  return isActive(state) && !onHold;
}

/** What a commit with several runs shows: the first of these any of them is in. */
const ATTENTION: readonly PipelineState[] = ['failed', 'running', 'pending', 'canceled', 'passed'];

/** What needs a look first. */
export const byAttention = (runs: readonly PipelineRun[]): PipelineRun[] =>
  [...runs].sort((a, b) => ATTENTION.indexOf(a.state) - ATTENTION.indexOf(b.state));

/** The runs that tell how a commit stands, what needs a look first and then the
 *  latest: one that was started again counts only once, as its latest. */
export function currentRuns(runs: readonly PipelineRun[]): PipelineRun[] {
  const latest = new Map<string, PipelineRun>();
  for (const run of runs) {
    const key = JSON.stringify([run.workflow, run.refKind, run.ref]);
    const other = latest.get(key);
    if (!other || other.startedAt < run.startedAt) latest.set(key, run);
  }
  return byAttention([...latest.values()].sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0)));
}

/** One state for the runs of a commit. */
export function commitState(runs: readonly PipelineRun[]): PipelineState | null {
  return currentRuns(runs)[0]?.state ?? null;
}

/** The jobs that made a pipeline fail. */
export function failedJobs(jobs: readonly PipelineJob[]): PipelineJob[] {
  return jobs.filter(job => job.state === 'failed' && !job.allowFailure);
}
