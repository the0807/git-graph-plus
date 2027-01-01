import type { MenuAction } from '../components/common/ContextMenu.svelte';
import type { PipelineJob, PipelineRun, RunAttempt } from '../../../src/pipelines/types';
import { t } from './i18n/index.svelte';
import { jobTime, runTime, shownState, STATE_ICONS } from './pipeline-format';
import { dateFormatStore } from './stores/date-format.svelte';

/** The times a run ran, to pick the one to show: `null` is the latest.
 *  `earlier` is null until the host has answered, `problem` why it couldn't. */
export function attemptMenu(run: PipelineRun, earlier: readonly RunAttempt[] | null, problem: string | null, now: number, show: (attempt: RunAttempt | null) => void): MenuAction[] {
  const entry = (label: string, of: Pick<PipelineRun, 'state' | 'onHold' | 'startedAt' | 'finishedAt'>, action: () => void): MenuAction => ({
    label,
    detail: [t(`pipelines.state.${shownState(of)}`), runTime(of, now), dateFormatStore.relative(of.startedAt)].filter(Boolean).join(' · '),
    icon: STATE_ICONS[shownState(of)].icon,
    iconColor: STATE_ICONS[shownState(of)].color,
    action,
  });
  return [
    entry(t('pipelines.attemptLatest', { number: run.attempt ?? 1 }), run, () => show(null)),
    ...(earlier ?? []).map(attempt => entry(t('pipelines.attempt', { number: attempt.attempt }), attempt, () => show(attempt))),
    ...(earlier ? [] : [{ label: problem ?? t('common.loading'), disabled: true, action: () => {} }]),
  ];
}

/** The same for a job, which GitLab runs again on its own. */
export function jobAttemptMenu(job: PipelineJob, now: number, show: (jobId: string) => void): MenuAction[] {
  const earlier = job.earlier ?? [];
  return [job, ...earlier].map((of, i) => ({
    label: i === 0 ? t('pipelines.attemptLatest', { number: earlier.length + 1 }) : t('pipelines.attempt', { number: earlier.length + 1 - i }),
    detail: [t(`pipelines.state.${shownState(of)}`), jobTime(of, now), of.startedAt && dateFormatStore.relative(of.startedAt)].filter(Boolean).join(' · '),
    icon: STATE_ICONS[shownState(of)].icon,
    iconColor: STATE_ICONS[shownState(of)].color,
    action: () => show(of.id),
  }));
}
