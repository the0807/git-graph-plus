<script lang="ts">
  import { flushSync, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import type { JobLogText, PipelineState, PipelineStep } from '../../../../src/pipelines/types';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { visibleRowRange } from '../../lib/graph-viewport';
  import { t } from '../../lib/i18n/index.svelte';
  import { logRows, stepRow } from '../../lib/log-steps';
  import { jobTime } from '../../lib/pipeline-format';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import { scaledRow } from '../../lib/ui-scale.svelte';

  // The log of one job. A log can have 100,000 lines: only those in view are
  // drawn. Its owner makes a new one for another job.

  interface Props {
    log: JobLogText;
    /** The job's name and state. */
    name: string;
    state: PipelineState;
    steps: readonly PipelineStep[];
    /** The line where each step starts; null for one that isn't in the log. */
    starts: readonly (number | null)[];
    /** The step gone to last. */
    pickedStep: number | null;
    now: number;
  }

  let { log, name, state: jobState, steps, starts, pickedStep, now }: Props = $props();

  const lineHeight = $derived(scaledRow(19));

  let box: HTMLDivElement | undefined = $state();
  let height = $state(0);
  let scrollTop = $state(0);
  // In a job that passed, what only looks like an error is none.
  const errors = $derived(jobState === 'passed' ? log.markedErrors : log.errors);
  let pickedError = $state(0);
  // There are fewer once a running job passes.
  const error = $derived(Math.max(0, Math.min(pickedError, errors.length - 1)));
  const current = $derived(errors[error] ?? -1);
  const errorLines = $derived(new Set(errors));
  /** The steps in the log, by their place among all. */
  const shownSteps = $derived(starts.flatMap((start, step) => (start === null ? [] : [step])));
  const folded = new SvelteSet<number>();
  const allFolded = $derived(shownSteps.every(step => folded.has(step)));
  const rows = $derived(logRows(log.lines.length, starts, folded));
  const range = $derived(visibleRowRange(scrollTop, height, lineHeight, rows.length));
  const width = $derived(log.lines.reduce((max, line) => Math.max(max, line.length), 0));

  /** Whether the end was in view before the last change of the log. */
  let atEnd = true;

  function scrollTo(top: number) {
    if (!box) return;
    box.scrollTop = Math.max(0, top);
    onscroll();
  }

  function onscroll() {
    if (!box) return;
    scrollTop = box.scrollTop;
    atEnd = scrollTop + box.clientHeight >= box.scrollHeight - lineHeight;
  }

  const showLine = (line: number) => scrollTo(rows.indexOf(line) * lineHeight - (box?.clientHeight ?? 0) / 3);
  const showEnd = () => scrollTo(rows.length * lineHeight - (box?.clientHeight ?? 0));

  /** Open a step and bring its start to the top. */
  export function showStep(step: number) {
    unfold(step);
    scrollTo(rows.indexOf(stepRow(step)) * lineHeight);
  }

  function unfold(step: number) {
    // The log has to have its new height before it is scrolled.
    flushSync(() => folded.delete(step));
  }

  function toggle(step: number) {
    if (!folded.delete(step)) folded.add(step);
  }

  function toggleAll() {
    const fold = !allFolded;
    flushSync(() => {
      folded.clear();
      if (fold) shownSteps.forEach(step => folded.add(step));
    });
    // Folded ones take little room: start at the first.
    if (fold) scrollTo(0);
  }

  let opened = false;
  $effect(() => {
    void log;
    untrack(() => {
      if (!opened) {
        opened = true;
        // How it ended, or how far it is; an error matters most where the job
        // failed.
        if (pickedStep !== null && starts[pickedStep] != null) scrollTo(rows.indexOf(stepRow(pickedStep)) * lineHeight);
        else if (jobState === 'failed' && current >= 0) showLine(current);
        else showEnd();
      } else if (atEnd) {
        showEnd();
      }
    });
  });

  function step(by: 1 | -1) {
    const { length } = errors;
    pickedError = (error + by + length) % length;
    const within = shownSteps.findLast(s => starts[s]! <= current);
    if (within !== undefined) unfold(within);
    showLine(current);
  }

  function copy() {
    getVsCodeApi().postMessage({ type: 'copyToClipboard', payload: { text: log.lines.join('\n') } });
  }
</script>

<div class="job-log motion-content">
  <div class="log-header">
    <span class="log-name truncate" use:tooltip={ifCut(name)}>{name}</span>
    <span class="log-label">{t('pipelines.log')}</span>
    {#if errors.length > 0}
      <span class="error-count"><i class="codicon codicon-error"></i> {t('pipelines.errorCount', { n: error + 1, count: errors.length })}</span>
      <button class="log-btn icon-btn" aria-label={t('pipelines.previousError')} use:tooltip={t('pipelines.previousError')} onclick={() => step(-1)}><i class="codicon codicon-arrow-up"></i></button>
      <button class="log-btn icon-btn" aria-label={t('pipelines.nextError')} use:tooltip={t('pipelines.nextError')} onclick={() => step(1)}><i class="codicon codicon-arrow-down"></i></button>
    {/if}
    {#if shownSteps.length > 0}
      {@const label = t(allFolded ? 'pipelines.expandSteps' : 'pipelines.collapseSteps')}
      <button class="log-btn icon-btn" aria-label={label} use:tooltip={label} onclick={toggleAll}><i class="codicon codicon-{allFolded ? 'expand-all' : 'collapse-all'}"></i></button>
    {/if}
    <button class="log-btn icon-btn" aria-label={t('pipelines.copyLog')} use:tooltip={t('pipelines.copyLog')} onclick={copy}><i class="codicon codicon-copy"></i></button>
  </div>
  {#if log.truncated}
    <div class="truncated"><i class="codicon codicon-info"></i> {t('pipelines.truncated')}</div>
  {/if}
  <!-- Focusable, so the arrow and page keys scroll it. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="log" role="region" aria-label={`${name} ${t('pipelines.log')}`} tabindex="0" bind:this={box} bind:clientHeight={height} {onscroll}>
    {#if log.lines.length === 0}
      <div class="empty">{t('pipelines.emptyLog')}</div>
    {/if}
    <div class="log-lines" style="height: {rows.length * lineHeight}px; --log-width: {width}ch;">
      <div style="transform: translateY({range.start * lineHeight}px);">
        {#each rows.slice(range.start, range.end) as row (row)}
          {#if row < 0}
            {@const n = stepRow(row)}
            {@const step = steps[n]}
            <button class="step-head" class:picked={n === pickedStep} aria-expanded={!folded.has(n)} style="height: {lineHeight}px;" onclick={() => toggle(n)}>
              <i class="codicon codicon-chevron-right motion-chevron" class:open={!folded.has(n)}></i>
              <span class="truncate" use:tooltip={ifCut(step.name)}>{step.name}</span>
              <span class="step-time">{jobTime(step, now)}</span>
            </button>
          {:else}
            <div class="log-line" class:error={errorLines.has(row)} class:current={row === current} style="height: {lineHeight}px;">
              <span class="line-number" aria-hidden="true">{row + 1}</span><span class="text">{log.lines[row]}</span>
            </div>
          {/if}
        {/each}
      </div>
    </div>
  </div>
</div>

<style>
  .job-log {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .log-header {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 3.4rem;
    padding: 0.4rem 1rem;
    border-bottom: 1px solid var(--border-color);
  }

  .log-name { font-weight: 600; }

  .log-label {
    margin-right: auto;
    white-space: nowrap;
    color: var(--text-secondary);
  }

  .error-count {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    white-space: nowrap;
    color: var(--status-danger);
    font-variant-numeric: tabular-nums;
  }

  .truncated {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.4rem 1rem;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    border-bottom: 1px solid var(--border-color);
  }

  .log {
    flex: 1;
    min-height: 0;
    overflow: auto;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: var(--text-sm);
  }

  .log:focus-visible {
    outline: 1px solid var(--vscode-focusBorder, #007fd4);
    outline-offset: -1px;
  }

  .empty { padding: 2rem; text-align: center; color: var(--text-secondary); }

  /* As wide as the widest line, drawn or not: the scrollbar stays put. */
  .log-lines { min-width: max(100%, calc(var(--log-width) + 7rem)); width: max-content; }

  .log-line {
    display: flex;
    align-items: center;
    white-space: pre;
    padding-right: 1rem;
  }

  .line-number {
    width: 5.6rem;
    flex-shrink: 0;
    padding-right: 1.2rem;
    text-align: right;
    color: var(--vscode-editorLineNumber-foreground, var(--text-secondary));
    user-select: none;
  }

  .step-head {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    padding: 0 1rem 0 0.6rem;
    background: linear-gradient(var(--fill-soft), var(--fill-soft)), var(--bg-primary);
    color: var(--text-primary);
    border-radius: 0;
    font-family: var(--vscode-font-family, sans-serif);
    font-size: var(--text-sm);
    font-weight: 600;
    text-align: left;
  }

  .step-head:hover { background: var(--bg-hover); }
  .step-head.picked { box-shadow: inset 3px 0 0 var(--vscode-focusBorder, #007fd4); }
  .step-head:focus-visible { outline: 1px solid var(--vscode-focusBorder, #007fd4); outline-offset: -1px; }

  .step-time {
    color: var(--text-secondary);
    font-weight: normal;
    font-variant-numeric: tabular-nums;
  }

  .log-line.error { background: color-mix(in srgb, var(--status-danger) 14%, transparent); }

  .log-line.current {
    background: color-mix(in srgb, var(--status-danger) 26%, transparent);
    box-shadow: inset 3px 0 0 var(--status-danger);
  }

  /* The gray of the others is lost on red. */
  :is(.log-line.error, .log-line.current) .line-number { color: var(--text-primary); }
</style>
