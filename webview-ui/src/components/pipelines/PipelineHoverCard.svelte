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
  const below = $derived(at !== null && at.icon.bottom + GAP + height <= window.innerHeight);
</script>

{#if at && summary}
  <div
    id={PIPELINE_CARD_ID}
    class="pipeline-card motion-popup"
    class:motion-up={!below}
    out:leaveCopy
    role="tooltip"
    bind:offsetHeight={height}
    style="right: {Math.max(8, window.innerWidth - at.icon.right - 8)}px; {below ? `top: ${at.icon.bottom + GAP}px` : `bottom: ${window.innerHeight - at.icon.top + GAP}px`};"
  >
    <div class="summary">
      <PipelineIcon state={summary.state} decorative />
      <span class="run-name">{summary.text}</span>
      <span class="secondary">{dateFormatStore.relative(summary.startedAt, 'narrow')}</span>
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
    min-width: min(320px, calc(100vw - 20px));
    max-width: min(480px, calc(100vw - 20px));
    padding: 10px 12px;
    background: var(--vscode-editorWidget-background, var(--bg-secondary));
    color: var(--text-primary);
    border: 1px solid var(--vscode-editorWidget-border, var(--border-color));
    border-radius: var(--radius-box);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
    pointer-events: none;
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .pipeline-card {
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
  }

  .summary, .run-line {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 3px 0;
  }

  .summary {
    margin-bottom: 4px;
    padding-bottom: 7px;
    border-bottom: 1px solid var(--border-color);
  }

  .run-name { font-weight: 600; }
  .secondary, .time { color: var(--text-secondary); }

  .run-title {
    display: flex;
    gap: 6px;
    min-width: 0;
  }

  .ref {
    display: inline-flex;
    min-width: 0;
    margin-left: auto;
    padding-left: 12px;
  }

  .time {
    min-width: 44px;
    margin-left: auto;
    text-align: right;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .ref + .time { margin-left: 0; }

  .problem {
    display: flex;
    gap: 7px;
    margin-top: 6px;
    font-size: 12px;
    color: var(--status-warning);
  }

  .more, .hint { color: var(--text-secondary); font-size: 12px; }

  .hint {
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--border-color);
  }
</style>
