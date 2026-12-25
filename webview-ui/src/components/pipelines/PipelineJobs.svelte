<script lang="ts">
  import type { PipelineJob } from '../../../../src/pipelines/types';
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { elapsed } from '../../lib/pipeline-format';
  import PipelineIcon from './PipelineIcon.svelte';

  // A run's jobs, by stage where it has some, and the steps of the shown one.

  interface Props {
    jobs: PipelineJob[];
    /** The id of the one shown. */
    shown: string | null;
    now: number;
    onPick: (jobId: string) => void;
  }

  let { jobs, shown, now, onPick }: Props = $props();
</script>

<div class="jobs" role="group" aria-label={t('pipelines.jobs')}>
  {#each jobs as job, i (job.id)}
    {#if job.stage && job.stage !== jobs[i - 1]?.stage}<div class="stage truncate">{job.stage}</div>{/if}
    <button
      class="job"
      class:shown={job.id === shown}
      aria-pressed={job.id === shown}
      use:tooltip={job.allowFailure ? t('pipelines.allowedToFail', { name: job.name }) : job.name}
      onclick={() => onPick(job.id)}
    >
      <PipelineIcon state={job.state} />
      <span class="name truncate">{job.name}</span>
      {#if job.state !== 'pending'}<span class="time">{elapsed(job, now)}</span>{/if}
    </button>
    {#if job.id === shown}
      {#each job.steps as step, n (n)}
        <div class="step">
          <PipelineIcon state={step.state} />
          <span class="name truncate" use:tooltip={step.name}>{step.name}</span>
          {#if step.state !== 'pending'}<span class="time">{elapsed(step, now)}</span>{/if}
        </div>
      {/each}
    {/if}
  {/each}
</div>

<style>
  .jobs {
    width: clamp(210px, 25%, 320px);
    flex-shrink: 0;
    overflow: auto;
    padding: 6px 0;
    border-right: 1px solid var(--border-color);
  }

  .stage {
    padding: 6px 12px 2px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .job, .step {
    display: flex;
    align-items: center;
    gap: 7px;
    width: 100%;
    padding: 5px 12px;
    text-align: left;
  }

  .job {
    background: transparent;
    color: var(--text-primary);
    border-radius: 0;
  }

  .job:hover { background: var(--bg-hover); }
  .job.shown { background: var(--bg-selected); color: var(--text-selected); }
  /* High contrast themes have no selection background. */
  .job.shown { outline: 1px solid var(--vscode-contrastActiveBorder, transparent); outline-offset: -1px; }
  .job.shown .time { color: inherit; }
  .job:focus-visible { outline: 1px solid var(--vscode-focusBorder, #007fd4); outline-offset: -1px; }

  .step { padding: 3px 12px 3px 30px; font-size: 12px; }
  .name { flex: 1; min-width: 0; }
  .time { color: var(--text-secondary); font-variant-numeric: tabular-nums; }
</style>
