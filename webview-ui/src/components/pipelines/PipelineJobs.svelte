<script lang="ts">
  import type { JobAction, PipelineJob, PipelineStep } from '../../../../src/pipelines/types';
  import { SvelteMap } from 'svelte/reactivity';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { foldSlide } from '../../lib/fold-slide';
  import { t } from '../../lib/i18n/index.svelte';
  import { hasOutput } from '../../lib/log-steps';
  import { elapsed, jobTime, shownState, waited } from '../../lib/pipeline-format';
  import { ACTION_ICONS } from '../../lib/pipeline-rerun';
  import PipelineIcon from './PipelineIcon.svelte';

  // A run's jobs, by stage where it has some, and their steps: those of the
  // shown one, and of what the user unfolds. A job that was retried has the
  // times before right after it, as on GitLab.

  interface Props {
    jobs: PipelineJob[];
    /** The id of the one shown. */
    shown: string | null;
    now: number;
    onPick: (jobId: string) => void;
    /** Where the shown job's steps start in its log; null for one that isn't in it. */
    stepLines: readonly (number | null)[];
    /** The step gone to last. */
    pickedStep: number | null;
    onPickStep: (jobId: string, step: number) => void;
    /** What the user can do with a job. */
    actionOf: (job: PipelineJob) => JobAction | null;
    /** Whether a rerun or cancel is on its way. */
    changing: boolean;
    onAction: (job: PipelineJob, action: JobAction) => void;
    /** Whether jobs may still come that aren't listed yet. */
    mayGrow: boolean;
  }

  let { jobs, shown, now, onPick, stepLines, pickedStep, onPickStep, actionOf, changing, onAction, mayGrow }: Props = $props();

  /** What the user folded or unfolded, by the job's id. */
  const chosen = new SvelteMap<string, boolean>();
  const isOpen = (id: string) => chosen.get(id) ?? id === shown;
  const rows = $derived(jobs.flatMap(job => [
    { job, attempt: null },
    ...(job.earlier ?? []).map((before, n, { length }) => ({ job: before, attempt: length - n })),
  ]));
  const hasActions = $derived(jobs.some(job => actionOf(job) !== null));
  const canFold = $derived(jobs.some(job => job.steps.length > 0));

  function pick(id: string) {
    if (chosen.get(id) === false) chosen.delete(id);
    onPick(id);
  }

  function timesOf(job: PipelineJob): string | undefined {
    const wait = waited(job, now);
    return wait ? t('pipelines.jobTimes', { wait, ran: elapsed(job, now) }) : undefined;
  }

  /** Whether there is something to go to. Of a job not shown, the log isn't here yet. */
  const canGoTo = (job: PipelineJob, step: number) => (job.id === shown ? stepLines[step] != null : hasOutput(job.steps[step]));
</script>

{#snippet stepRow(step: PipelineStep)}
  <PipelineIcon state={step.state} />
  <span class="name truncate" use:tooltip={ifCut(step.name)}>{step.name}</span>
  {#if jobTime(step, now)}<span class="time">{jobTime(step, now)}</span>{/if}
{/snippet}

<div class="jobs motion-content" class:has-actions={hasActions} role="group" aria-label={t('pipelines.jobs')}>
  {#each rows as { job, attempt }, i (job.id)}
    {@const action = actionOf(job)}
    {#if job.stage && job.stage !== rows[i - 1]?.job.stage}
      <div class="stage">
        <span class="name truncate" use:tooltip={ifCut(job.stage)}>{job.stage}</span>
        <span class="count">{jobs.filter(({ stage }) => stage === job.stage).length}</span>
      </div>
    {/if}
    <div class="job-row" class:earlier={attempt !== null} class:no-action={!action} class:shown={job.id === shown} class:selected={job.id === shown && (pickedStep === null || !isOpen(job.id))}>
      {#if job.steps.length > 0}
        <button class="fold" aria-label={t('pipelines.stepsOf', { name: job.name })} aria-expanded={isOpen(job.id)} onclick={() => chosen.set(job.id, !isOpen(job.id))}>
          <i class="codicon codicon-chevron-right motion-chevron" class:open={isOpen(job.id)}></i>
        </button>
      {:else if canFold}
        <span class="no-fold"></span>
      {/if}
      <button
        class="job"
        aria-pressed={job.id === shown}
        use:tooltip={job.allowFailure ? t('pipelines.allowedToFail', { name: job.name }) : ifCut(job.name)}
        onclick={() => pick(job.id)}
      >
        <PipelineIcon state={shownState(job)} />
        <span class="name truncate">{job.name}</span>
        {#if attempt !== null}
          <i class="codicon codicon-history" role="img" aria-label={t('pipelines.attempt', { number: attempt })} use:tooltip={t('pipelines.attempt', { number: attempt })}></i>
        {/if}
        {#if jobTime(job, now)}
          <span class="time" use:tooltip={timesOf(job)}>{jobTime(job, now)}</span>
        {:else if job.state === 'pending' && waited(job, now)}
          <span class="time">{t('pipelines.waiting', { time: waited(job, now) })}</span>
        {:else if job.onHold}
          <span class="time">{t(`pipelines.state.${job.onHold}`)}</span>
        {/if}
      </button>
      {#if action}
        <button class="job-action icon-btn" disabled={changing} aria-label="{t(`${action}Job.title`)}: {job.name}" use:tooltip={t(`${action}Job.title`)} onclick={() => onAction(job, action)}>
          <i class="codicon codicon-{ACTION_ICONS[action]}"></i>
        </button>
      {/if}
    </div>
    {#if isOpen(job.id)}
      <div transition:foldSlide>
        {#each job.steps as step, n (n)}
          {#if canGoTo(job, n)}
            {@const picked = job.id === shown && n === pickedStep}
            <button class="step" class:selected={picked} aria-pressed={picked} onclick={() => onPickStep(job.id, n)}>{@render stepRow(step)}</button>
          {:else}
            <div class="step">{@render stepRow(step)}</div>
          {/if}
        {/each}
      </div>
    {/if}
  {/each}
  {#if mayGrow}<div class="later">{t('pipelines.laterJobs')}</div>{/if}
</div>

<style>
  .jobs {
    width: var(--jobs-width);
    /* The log keeps some room, however wide this was made. */
    max-width: calc(100% - 24rem);
    flex-shrink: 0;
    overflow: auto;
    padding: 0.6rem 0;
  }

  .stage {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    margin-top: 0.8rem;
    padding: 0.5rem 1.2rem;
    font-size: var(--text-sm);
    font-weight: 600;
    border: solid var(--border-color);
    border-width: 1px 0;
  }

  /* The header above has a line of its own. */
  .stage:first-child { margin-top: -0.6rem; border-top: none; }
  .count { font-weight: 400; color: var(--text-secondary); }

  .later {
    padding: 0.8rem 1.2rem 0.4rem;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }

  .job-row {
    display: flex;
    align-items: center;
    transition: background var(--motion-hover);
  }

  .fold, .no-fold {
    width: 2.4rem;
    flex-shrink: 0;
  }

  .fold {
    display: flex;
    justify-content: center;
    padding: 0.5rem 0;
    margin-left: 0.4rem;
    background: transparent;
    color: inherit;
    border-radius: 0;
  }

  .no-fold { margin-left: 0.4rem; }
  .fold + .job, .no-fold + .job { padding-left: 0.2rem; }

  .job, .step {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    width: 100%;
    min-width: 0;
    padding: 0.5rem 1.2rem;
    text-align: left;
  }

  .job, button.step:not(.selected) {
    background: transparent;
    color: inherit;
  }

  .job, .step { border-radius: 0; }

  .job-action {
    margin-right: 0.6rem;
    color: inherit;
  }

  /* Its place is kept, so the times don't move. */
  .job-row:not(.shown, :hover, :focus-within) .job-action { opacity: 0; }

  :is(.job-row, button.step):not(.selected):hover { background: var(--bg-hover); }
  /* Only the step where one is picked: its job is just bold then. */
  .job-row.shown .name { font-weight: 600; }
  .earlier { color: var(--text-secondary); }
  .earlier .codicon-history { font-size: 1.2rem; }
  /* Under the name of the job it was. */
  .earlier .job { padding-left: 3.5rem; }
  .earlier:not(.selected) :global(.pipeline-icon) { opacity: 0.6; }
  .selected { background: var(--bg-selected); color: var(--text-selected); }
  /* High contrast themes have no selection background. */
  .selected { outline: 1px solid var(--vscode-contrastActiveBorder, transparent); outline-offset: -1px; }
  .selected .time { color: inherit; }
  :is(.fold, .job, button.step):focus-visible { outline: 1px solid var(--vscode-focusBorder, #007fd4); outline-offset: -1px; }

  /* A button's line height, also before the log makes it one: the rows would move. */
  .step { padding: 0.3rem 1.2rem 0.3rem 4rem; font-size: var(--text-sm); line-height: normal; }
  /* The times stay in line with those before a button. */
  .has-actions :is(.no-action .job, .step) { padding-right: 4.2rem; }
  .name { flex: 1; min-width: 0; }
  .time { white-space: nowrap; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
</style>
