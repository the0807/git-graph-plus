import type { Hold, PipelineJob, PipelineRun, PipelineState } from '../../../src/pipelines/types';

const pad = (n: number) => String(n).padStart(2, '0');

/** A state as it is shown: one that waits for somebody says for what, and a
 *  job or step is `later` while others have to end before it: nothing holds it
 *  up. `warning` is a job that failed without failing its run. */
export type ShownState = PipelineState | Hold | 'later' | 'warning';
/** `queuedAt` is that of a job. A run waits for no other job. */
export const shownState = ({ state, onHold, queuedAt, allowFailure }: Pick<PipelineRun, 'state' | 'onHold'> & { queuedAt?: string | null; allowFailure?: boolean }): ShownState =>
  onHold ?? (state === 'failed' && allowFailure ? 'warning' : null) ?? (state === 'pending' && queuedAt === null ? 'later' : state);

/** The codicon and the color of each state. */
export const STATE_ICONS = {
  passed: { icon: 'check', color: 'var(--status-success)' },
  failed: { icon: 'close', color: 'var(--status-danger)' },
  warning: { icon: 'warning', color: 'var(--status-warning)' },
  running: { icon: 'loading codicon-modifier-spin', color: 'var(--status-warning)' },
  pending: { icon: 'circle-filled', color: 'var(--status-warning)' },
  later: { icon: 'circle-filled', color: 'var(--text-secondary)' },
  canceled: { icon: 'circle-slash', color: 'var(--text-secondary)' },
  manual: { icon: 'gear', color: 'var(--text-secondary)' },
  approval: { icon: 'clockface', color: 'var(--status-warning)' },
} as const satisfies Record<ShownState, { icon: string; color: string }>;

/** Codicons of what a run is of. A branch is the remote's, which is where the
 *  pipelines run. */
export const REF_ICONS = { branch: 'cloud', tag: 'tag', request: 'git-pull-request' } as const satisfies Record<PipelineRun['refKind'], string>;

/** A commit can have dozens of runs (scheduled ones): no more are listed. */
export const MAX_COMMIT_RUNS = 10;

/** How long a run, job or step took, or has been running by `now`: `1:19`,
 *  `1:02:03`. Empty before it starts. */
export function elapsed({ startedAt, finishedAt }: { startedAt: string | null; finishedAt: string | null }, now: number): string {
  if (!startedAt) return '';
  const ms = (finishedAt ? Date.parse(finishedAt) : now) - Date.parse(startedAt);
  // The forge's clock may be ahead of this one.
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** The same for a job or step. Empty also for a skipped one, which took no time. */
export function jobTime(job: Pick<PipelineJob, 'state' | 'startedAt' | 'finishedAt'>, now: number): string {
  if (job.state === 'pending') return '';
  const time = elapsed(job, now);
  return job.state === 'canceled' && time === '0:00' ? '' : time;
}

/** The same for a run. Empty while it waits, and when its end isn't known. */
export function runTime(run: Pick<PipelineRun, 'state' | 'startedAt' | 'finishedAt'>, now: number): string {
  return run.state === 'running' || (run.state !== 'pending' && run.finishedAt) ? elapsed(run, now) : '';
}

/** How long a job waited for a runner, or has by `now`. Empty where that isn't
 *  known, and for one that waits for somebody. */
export function waited({ state, onHold, queuedAt, startedAt }: PipelineJob, now: number): string {
  // GitHub gives a start to a waiting job too.
  const waiting = state === 'pending';
  if (onHold || (!waiting && !startedAt)) return '';
  return elapsed({ startedAt: queuedAt, finishedAt: waiting ? null : startedAt }, now);
}
