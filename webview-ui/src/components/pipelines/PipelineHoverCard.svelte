<script lang="ts">
  import { byAttention } from '../../../../src/pipelines/status';
  import { t } from '../../lib/i18n/index.svelte';
  import { leaveCopy } from '../../lib/leave-copy';
  import { runTime } from '../../lib/pipeline-format';
  import { problemText } from '../../lib/pipeline-problem';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { PIPELINE_CARD_ID, pipelineHover } from '../../lib/stores/pipeline-hover.svelte';
  import { pipelineStore } from '../../lib/stores/pipelines.svelte';
  import { refKey } from '../../lib/utils/pipeline-filter.svelte';
  import { secondClock } from '../../lib/utils/second-clock.svelte';
  import PipelineIcon from './PipelineIcon.svelte';
  import PipelineRef from './PipelineRef.svelte';

  // The runs behind a graph icon. Outside the rows, which fade and clip.

  /** A commit can have dozens of runs (scheduled ones). */
  const MAX_RUNS = 10;
  const GAP = 6;

  const at = $derived(pipelineHover.at);
  const runs = $derived(at ? byAttention(pipelineStore.runsOf(at.hash)) : []);
  const clock = secondClock(() => runs.some(run => run.state === 'running'));
  const sameRef = $derived(new Set(runs.map(refKey)).size === 1);
  const summary = $derived.by(() => {
    const state = at && pipelineStore.stateOf(at.hash);
    if (!state) return null;
    const count = runs.filter(run => run.state === state).length;
    const name = t(`pipelines.state.${state}`);
    return {
      state,
      text: count === runs.length ? name : t('pipelines.summary', { state: name, count, total: runs.length }),
      startedAt: runs.map(run => run.startedAt).sort().at(-1)!,
    };
  });
  /** Why the icon may be old. */
  const problem = $derived.by(() => {
    const { data } = pipelineStore;
    return data?.state === 'ready' && data.problem ? problemText(data.problem, data.host) : null;
  });
  let height = $state(0);
  const below = $derived(at !== null && at.anchor.bottom + GAP + height <= window.innerHeight);
</script>

{#if at && summary}
  <div
    id={PIPELINE_CARD_ID}
    class="pipeline-card card-surface motion-popup"
    class:motion-up={!below}
    out:leaveCopy
    role="tooltip"
    bind:offsetHeight={height}
    style="right: {Math.max(8, window.innerWidth - at.anchor.right - 8)}px; {below ? `top: ${at.anchor.bottom + GAP}px` : `bottom: ${window.innerHeight - at.anchor.top + GAP}px`};"
  >
    <div class="summary">
      <PipelineIcon state={summary.state} decorative />
      <span class="run-name">{summary.text}</span>
      <span class="secondary">{dateFormatStore.relative(summary.startedAt)}</span>
      {#if sameRef}<span class="ref"><PipelineRef run={runs[0]} /></span>{/if}
    </div>
    {#each runs.slice(0, MAX_RUNS) as run (run.id)}
      <div class="run-line">
        <PipelineIcon state={run.state} />
        <span class="run-title"><span class="truncate">{run.name}</span> <span class="secondary">#{run.number}</span></span>
        {#if !sameRef}<span class="ref"><PipelineRef {run} /></span>{/if}
        <span class="time">{runTime(run, clock.now) || t(`pipelines.state.${run.state}`)}</span>
      </div>
    {/each}
    {#if runs.length > MAX_RUNS}
      <div class="more">{t('pipelines.moreRuns', { count: runs.length - MAX_RUNS })}</div>
    {/if}
    {#if problem}<div class="problem"><i class="codicon codicon-warning"></i> <span>{problem}</span></div>{/if}
    <div class="hint">{t('pipelines.openHint')}</div>
  </div>
{/if}

<style>
  .pipeline-card {
    position: fixed;
    z-index: 2000;
    min-width: min(32rem, calc(100vw - 2rem));
    max-width: min(48rem, calc(100vw - 2rem));
    padding: 1rem 1.2rem;
    pointer-events: none;
  }

  .summary, .run-line {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    padding: 0.3rem 0;
  }

  .summary {
    margin-bottom: 0.4rem;
    padding-bottom: 0.7rem;
    border-bottom: 1px solid var(--border-color);
  }

  .run-name { font-weight: 600; }
  .summary > .run-name, .secondary { flex-shrink: 0; white-space: nowrap; }
  .secondary, .time { color: var(--text-secondary); }

  .run-title {
    display: flex;
    gap: 0.6rem;
    min-width: 0;
  }

  .ref {
    display: inline-flex;
    min-width: 0;
    margin-left: auto;
    padding-left: 1.2rem;
  }

  .time {
    min-width: 4.4rem;
    margin-left: auto;
    text-align: right;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .ref + .time { margin-left: 0; }

  .problem {
    display: flex;
    gap: 0.7rem;
    margin-top: 0.6rem;
    font-size: var(--text-sm);
    color: var(--status-warning);
  }

  .more, .hint { color: var(--text-secondary); font-size: var(--text-sm); }

  .hint {
    font-size: var(--text-xs);
    margin-top: 0.6rem;
    padding-top: 0.6rem;
    border-top: 1px solid var(--border-color);
  }
</style>
