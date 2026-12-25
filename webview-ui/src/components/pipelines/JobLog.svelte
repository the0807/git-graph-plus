<script lang="ts">
  import { untrack } from 'svelte';
  import { isActive } from '../../../../src/pipelines/status';
  import type { JobLogText, PipelineState } from '../../../../src/pipelines/types';
  import { tooltip } from '../../lib/actions/tooltip';
  import { visibleRowRange } from '../../lib/graph-viewport';
  import { t } from '../../lib/i18n/index.svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';

  // The log of one job. A log can have 100,000 lines: only those in view are
  // drawn. Its owner makes a new one for another job.

  interface Props {
    log: JobLogText;
    /** The job's name and state. */
    name: string;
    state: PipelineState;
  }

  let { log, name, state: jobState }: Props = $props();

  const LINE_HEIGHT = 19;

  let box: HTMLDivElement | undefined = $state();
  let height = $state(0);
  let scrollTop = $state(0);
  // Which of the log's errors is the current one.
  let error = $state(0);
  const current = $derived(log.errors[error] ?? -1);
  const errorLines = $derived(new Set(log.errors));
  const range = $derived(visibleRowRange(scrollTop, height, LINE_HEIGHT, log.lines.length));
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
    atEnd = scrollTop + box.clientHeight >= box.scrollHeight - LINE_HEIGHT;
  }

  const showLine = (line: number) => scrollTo(line * LINE_HEIGHT - (box?.clientHeight ?? 0) / 3);
  const showEnd = () => scrollTo(log.lines.length * LINE_HEIGHT - (box?.clientHeight ?? 0));

  let opened = false;
  $effect(() => {
    void log;
    untrack(() => {
      if (!opened) {
        opened = true;
        // What the user came for: the error, or how far it is.
        if (current >= 0) showLine(current);
        else if (jobState === 'failed' || isActive(jobState)) showEnd();
        else atEnd = false;
      } else if (atEnd) {
        showEnd();
      }
    });
  });

  function step(by: 1 | -1) {
    const { length } = log.errors;
    error = (error + by + length) % length;
    showLine(current);
  }

  function copy() {
    getVsCodeApi().postMessage({ type: 'copyToClipboard', payload: { text: log.lines.join('\n') } });
  }
</script>

<div class="job-log">
  <div class="log-header">
    <span class="log-name truncate">{name}</span>
    <span class="log-label">{t('pipelines.log')}</span>
    {#if log.errors.length > 0}
      <span class="error-count"><i class="codicon codicon-error"></i> {t('pipelines.errorCount', { n: error + 1, count: log.errors.length })}</span>
      <button class="log-btn" aria-label={t('pipelines.previousError')} use:tooltip={t('pipelines.previousError')} onclick={() => step(-1)}><i class="codicon codicon-arrow-up"></i></button>
      <button class="log-btn" aria-label={t('pipelines.nextError')} use:tooltip={t('pipelines.nextError')} onclick={() => step(1)}><i class="codicon codicon-arrow-down"></i></button>
    {/if}
    <button class="log-btn" aria-label={t('pipelines.copyLog')} use:tooltip={t('pipelines.copyLog')} onclick={copy}><i class="codicon codicon-copy"></i></button>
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
    <div class="log-lines" style="height: {log.lines.length * LINE_HEIGHT}px; --log-width: {width}ch;">
      <div style="transform: translateY({range.start * LINE_HEIGHT}px);">
        {#each log.lines.slice(range.start, range.end) as text, i (range.start + i)}
          {@const line = range.start + i}
          <div class="log-line" class:error={errorLines.has(line)} class:current={line === current} style="height: {LINE_HEIGHT}px;">
            <span class="line-number" aria-hidden="true">{line + 1}</span><span class="text">{text}</span>
          </div>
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
    gap: 6px;
    min-height: 34px;
    padding: 4px 10px;
    border-bottom: 1px solid var(--border-color);
  }

  .log-name { font-weight: 600; }

  .log-label {
    margin-right: auto;
    color: var(--text-secondary);
  }

  .error-count {
    display: flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    color: var(--status-danger);
    font-variant-numeric: tabular-nums;
  }

  .log-btn {
    display: flex;
    padding: 4px;
    background: transparent;
    color: var(--text-secondary);
  }

  .truncated {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    color: var(--text-secondary);
    font-size: 12px;
    border-bottom: 1px solid var(--border-color);
  }

  .log {
    flex: 1;
    min-height: 0;
    overflow: auto;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 12px;
  }

  .log:focus-visible {
    outline: 1px solid var(--vscode-focusBorder, #007fd4);
    outline-offset: -1px;
  }

  .empty { padding: 20px; text-align: center; color: var(--text-secondary); }

  /* As wide as the widest line, drawn or not: the scrollbar stays put. */
  .log-lines { min-width: max(100%, calc(var(--log-width) + 70px)); width: max-content; }

  .log-line {
    display: flex;
    align-items: center;
    white-space: pre;
    padding-right: 10px;
  }

  .line-number {
    width: 56px;
    flex-shrink: 0;
    padding-right: 12px;
    text-align: right;
    color: var(--text-secondary);
    opacity: 0.6;
    user-select: none;
  }

  .log-line.error { background: color-mix(in srgb, var(--status-danger) 14%, transparent); }

  .log-line.current {
    background: color-mix(in srgb, var(--status-danger) 26%, transparent);
    box-shadow: inset 3px 0 0 var(--status-danger);
  }
</style>
