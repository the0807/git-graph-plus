<script lang="ts">
  import { untrack } from 'svelte';
  import type { PipelineRun } from '../../../../src/pipelines/types';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { runTime, shownState } from '../../lib/pipeline-format';
  import { runTitle } from '../../lib/pipeline-title';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { pipelineStore } from '../../lib/stores/pipelines.svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { followArrivals } from '../../lib/utils/list-motion.svelte';
  import { secondClock } from '../../lib/utils/second-clock.svelte';
  import PipelineIcon from './PipelineIcon.svelte';
  import PipelineRef from './PipelineRef.svelte';

  // The runs, the latest first. Tab stops at the selected one; the arrow keys
  // move from there.

  interface Props {
    runs: readonly PipelineRun[];
    selectedId: string | null;
    /** Only the state and age of each, for the column a folded list leaves. */
    compact?: boolean;
    /** The arrow keys only move the focus: a picked run takes the list's place. */
    focusOnly?: boolean;
    onSelect: (runId: string) => void;
    /** The selected row is to be in view. */
    onReveal: (row: Element) => void;
  }

  let { runs, selectedId, compact = false, focusOnly = false, onSelect, onReveal }: Props = $props();

  const tabStop = $derived(runs.some(run => run.id === selectedId) ? selectedId : runs[0]?.id ?? null);

  // One opened from the graph can be far down.
  let list: HTMLDivElement | undefined = $state();
  followArrivals({ pane: () => list?.parentElement, ids: () => runs.map(run => run.id), source: () => pipelineStore.data });
  $effect(() => {
    if (selectedId === null) return;
    const row = list?.querySelector('.selected');
    if (row) untrack(() => onReveal(row));
  });

  function onkeydown(e: KeyboardEvent) {
    const row = e.currentTarget as HTMLElement;
    const rows = row.parentElement!.children;
    const next = e.key === 'ArrowDown' ? row.nextElementSibling
      : e.key === 'ArrowUp' ? row.previousElementSibling
      : e.key === 'Home' ? rows[0]
      : e.key === 'End' ? rows[rows.length - 1]
      : undefined;
    if (next === undefined) return;
    e.preventDefault();
    if (!(next instanceof HTMLElement) || next.dataset.run === undefined) return;
    if (!focusOnly) onSelect(next.dataset.run);
    next.focus();
  }

  const nameOf = (run: PipelineRun) => run.name || `#${run.number}`;
  const timeOf = (run: PipelineRun) => runTime(run, clock.now);

  /** What a row says, where the column has no room for it. */
  function summary(run: PipelineRun): string {
    return [
      [run.name && `${run.name} #${run.number}`, run.ref].filter(Boolean).join(' · ') || nameOf(run),
      runTitle(run) || shortHash(run.hash),
      [t(`pipelines.state.${shownState(run)}`), timeOf(run), dateFormatStore.relative(run.startedAt), run.attempt && t('pipelines.attempt', { number: run.attempt })].filter(Boolean).join(' · '),
    ].join('\n');
  }

  const clock = secondClock(() => runs.some(run => run.state === 'running'));
</script>

<div class="run-list" class:compact bind:this={list} role="listbox" aria-label={t('toolbar.pipelines')}>
  {#each runs as run (run.id)}
    <button
      class="run"
      class:selected={run.id === selectedId}
      role="option"
      aria-selected={run.id === selectedId}
      data-run={run.id}
      aria-label={compact ? summary(run) : undefined}
      use:tooltip={compact ? summary(run) : undefined}
      tabindex={run.id === tabStop ? 0 : -1}
      onclick={() => onSelect(run.id)}
      {onkeydown}
    >
      {#if compact}
        <PipelineIcon state={shownState(run)} decorative />
        <span class="run-age truncate">{dateFormatStore.relative(run.startedAt)}</span>
      {:else}
        <span class="run-text">
          <span class="run-title">
            <PipelineIcon state={shownState(run)} />
            <span class="run-name truncate" use:tooltip={ifCut(nameOf(run))}>{nameOf(run)}</span>
            <PipelineRef {run} />
          </span>
          <span class="run-commit truncate" use:tooltip={ifCut(runTitle(run))}>{runTitle(run) || shortHash(run.hash)}</span>
          <span class="run-when">
            <span>{timeOf(run) || t(`pipelines.state.${shownState(run)}`)}</span>
            <span aria-hidden="true">·</span>
            <span use:tooltip={dateFormatStore.long(run.startedAt)}>{dateFormatStore.relative(run.startedAt)}</span>
            {#if run.attempt}
              <span aria-hidden="true">·</span>
              <span class="truncate">{t('pipelines.attempt', { number: run.attempt })}</span>
            {/if}
          </span>
        </span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .run {
    display: flex;
    align-items: center;
    width: 100%;
    padding: 0.8rem var(--gutter);
    background: transparent;
    color: var(--text-primary);
    border-radius: 0;
    text-align: left;
  }

  .run-list:not(.compact) .run + .run { border-top: 1px solid var(--border-color); }

  .run:hover { background: var(--bg-hover); }
  .run.selected { background: var(--bg-selected); color: var(--text-selected); }
  /* High contrast themes have no selection background. */
  .run.selected { outline: 1px solid var(--vscode-contrastActiveBorder, transparent); outline-offset: -1px; }
  .run:focus-visible { outline: 1px solid var(--vscode-focusBorder, #007fd4); outline-offset: -1px; }

  .compact .run {
    flex-direction: column;
    gap: 1px;
    padding: 0.6rem 0.4rem;
  }

  /* Unlike the shown job next to it, which has the full background. */
  .compact .run.selected {
    background: var(--bg-hover);
    color: var(--text-primary);
    box-shadow: inset 3px 0 0 var(--vscode-focusBorder, #007fd4);
  }

  .run-age {
    max-width: 100%;
    font-size: var(--text-xs);
    line-height: 1.35;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
  }

  .compact .run.selected .run-age { color: inherit; }

  .run-text {
    flex: 1;
    min-width: 0;
    padding-left: 2.6rem;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }

  .run-title {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    min-width: 0;
  }

  /* Before the name, with the lines below in line with it. */
  .run-title > :global(.pipeline-icon) { margin: 0 0.2rem 0 -2.6rem; }

  /* The badge gives way first, down to what a long name leaves it. */
  .run-name { flex: 0 1 auto; max-width: 60%; margin-right: auto; font-weight: 600; }

  .run-title > :global(.pipeline-ref) { flex: 0 1000 auto; }

  .run-commit, .run-when {
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }

  .run.selected :is(.run-commit, .run-when) { color: inherit; opacity: 0.8; }

  .run-when {
    display: flex;
    gap: 0.5rem;
    font-variant-numeric: tabular-nums;
  }
</style>
