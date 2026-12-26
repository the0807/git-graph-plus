import type { PipelineProblem } from '../../../src/pipelines/types';
import { t } from './i18n/index.svelte';
import { dateFormatStore } from './stores/date-format.svelte';

/** Why the pipelines on screen may be old, and when they are looked for again. */
export function problemText({ kind, until }: PipelineProblem, host: string): string {
  const why = t(`pipelines.problem.${kind}`, { host });
  if (!until) return why;
  const time = new Date(until).toLocaleTimeString(dateFormatStore.locale, { timeStyle: 'short' });
  return `${why} ${t('pipelines.until', { time })}`;
}
