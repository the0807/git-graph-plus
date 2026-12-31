import type { MenuAction } from '../components/common/ContextMenu.svelte';
import type { PipelineRun, RunAttempt } from '../../../src/pipelines/types';
import { t } from './i18n/index.svelte';
import { runTime, shownState, STATE_ICONS } from './pipeline-format';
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
