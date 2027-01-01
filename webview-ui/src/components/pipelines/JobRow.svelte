<script lang="ts">
  import type { JobAction, PipelineJob } from '../../../../src/pipelines/types';
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { elapsed, jobTime, waited } from '../../lib/pipeline-format';
  import type { CardJob } from '../../lib/pipeline-layout';
  import { ACTION_ICONS } from '../../lib/pipeline-rerun';
  import PipelineIcon from './PipelineIcon.svelte';

  // A job on a card of the diagram. One that the forge doesn't list is only
  // text: there is nothing to open.

  export interface RowActions {
    now: number;
    /** What the user can do with a job. */
    actionOf: (job: PipelineJob) => JobAction | null;
    /** Whether a rerun or cancel is on its way. */
    changing: boolean;
    onPick: (jobId: string) => void;
    onAction: (job: PipelineJob, action: JobAction) => void;
  }

  interface Props extends RowActions {
    row: CardJob;
    selected: boolean;
    /** Beside the job under the mouse: one it waits for or that waits for it. */
    related?: boolean;
    dimmed?: boolean;
    onHover?: (row: CardJob | null) => void;
  }

  let { row, selected, related = false, dimmed = false, onHover, now, actionOf, changing, onPick, onAction }: Props = $props();

  const job = $derived(row.job);
  const action = $derived(job && actionOf(job));
  const starts = $derived(action === 'start');
  /** What is before the last part gives way first: `a / b / the name`. */
  const cut = $derived(row.name.lastIndexOf(' / '));
  const label = $derived(job?.allowFailure ? t('pipelines.allowedToFail', { name: job.name }) : null);

  const time = $derived.by(() => {
    // Its icon and faint name say so.
    if (!job || row.skipped) return '';
    if (jobTime(job, now)) return jobTime(job, now);
    // For one started by hand its icon says so.
    if (job.onHold) return job.onHold === 'manual' ? '' : t(`pipelines.state.${job.onHold}`);
    if (job.state === 'canceled') return t('pipelines.canceled');
    return job.state === 'pending' && waited(job, now) ? t('pipelines.waiting', { time: waited(job, now) }) : '';
  });
  const times = $derived.by(() => {
    const wait = job && jobTime(job, now) ? waited(job, now) : '';
    return job && wait ? t('pipelines.jobTimes', { wait, ran: elapsed(job, now) }) : undefined;
  });
</script>

{#snippet content()}
  <span class="icon" use:fadeOnChange={row.state}><PipelineIcon state={row.state} /></span>
  <span class="name" use:tooltip={label ?? ifCut(job?.name ?? row.name)}>
    {#if cut > 0}<span class="caller truncate" class:short={cut <= 8}>{row.name.slice(0, cut)}</span><span class="truncate">&nbsp;/ {row.name.slice(cut + 3)}</span>{:else}<span class="truncate">{row.name}</span>{/if}
  </span>
  {#if time}<span class="time" use:tooltip={times}>{time}</span>{/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="job-row" class:selected class:related class:dimmed class:starts class:quiet={row.skipped || row.state === 'pending' || row.state === 'later' || row.state === 'canceled' || row.state === 'manual'} onmouseenter={() => onHover?.(row)} onmouseleave={() => onHover?.(null)}>
  {#if job}
    <button class="job" data-nav data-job={job.id} tabindex="-1" aria-pressed={selected} onclick={() => onPick(job.id)}>{@render content()}</button>
    {#if action}
      <button class="job-action icon-btn" tabindex="-1" disabled={changing} aria-label="{t(`${action}Job.title`)}: {job.name}" use:tooltip={t(`${action}Job.title`)} onclick={() => onAction(job, action)}>
        <i class="codicon codicon-{ACTION_ICONS[action]}"></i>
      </button>
    {/if}
  {:else}
    <div class="job">{@render content()}</div>
  {/if}
</div>

<style>
  .job-row {
    position: relative;
    display: flex;
    align-items: center;
    height: var(--row-height);
    /* The card's, or that of its list. */
    border-radius: inherit;
    transition: background var(--motion-hover), opacity var(--motion-hover);
  }

  .job {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 0.7rem;
    padding: var(--row-padding);
    border-radius: inherit;
    background: transparent;
    color: inherit;
    font-size: inherit;
    text-align: left;
  }

  .job:focus-visible { outline: 1px solid var(--accent); outline-offset: -1px; }

  .icon { display: inline-flex; flex-shrink: 0; }

  /* An emoji makes its part taller. */
  .name { flex: 1; min-width: 0; display: flex; align-items: baseline; }
  .name > :global(.truncate) { flex: 0 1 auto; min-width: 0; }
  .name > .caller { flex-shrink: 20; min-width: 4ch; }
  .name > .caller.short { flex-shrink: 0; min-width: 0; }

  .time {
    flex-shrink: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }

  .quiet .name { color: var(--text-secondary); }

  .job-row:not(.selected):has(button.job):hover { background: var(--bg-hover); }
  .job-row.related { background: var(--accent-soft); }
  .job-row.dimmed { opacity: 0.5; }
  .job-row.selected { background: var(--bg-selected); color: var(--text-selected); }
  /* High contrast themes have no selection background. */
  .job-row.selected { outline: 1px solid var(--vscode-contrastActiveBorder, transparent); outline-offset: -1px; }
  .selected :is(.name, .time) { color: inherit; }
  .selected .name { font-weight: 600; }

  /* Over the time, which it takes the place of. */
  .job-action {
    position: absolute;
    right: 0.4rem;
    min-width: 2.2rem;
    height: 2.2rem;
    opacity: 0;
  }

  .job-action > .codicon { font-size: 1.3rem; }
  .selected .job-action { color: inherit; }

  .job-row:has(.job-action):is(:hover, :focus-within) .time { visibility: hidden; }
  .job-row:is(:hover, :focus-within, .starts) .job-action { opacity: 1; }
  .starts .job { padding-right: 3.2rem; }
</style>
