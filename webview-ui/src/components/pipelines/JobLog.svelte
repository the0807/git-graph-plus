<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { BUFFER_ROWS } from '../../lib/graph-viewport';
  import { t } from '../../lib/i18n/index.svelte';
  import { logParts } from '../../lib/log-parts';
  import { headOf, LogPlaces, logRows } from '../../lib/log-rows';
  import { motionOff } from '../../lib/motion.svelte';
  import { jobTime, shownState } from '../../lib/pipeline-format';
  import { uiPrefs } from '../../lib/stores/uiPrefs.svelte';
  import { scaled, scaledRow } from '../../lib/ui-scale.svelte';
  import { MORPH_TIMING } from '../../lib/utils/graph-morph';
  import type { LogView } from '../../lib/utils/log-view.svelte';
  import PipelineIcon from './PipelineIcon.svelte';

  // The steps of one job and its log. A log can have 100,000 lines: only those
  // in view are drawn. Its owner makes a new one for another job.

  interface Props {
    /** Without a log it has the steps alone, as of a job that still runs. */
    view: LogView;
    name: string;
    now: number;
  }

  let { view, name, now }: Props = $props();

  const LINE = $derived(scaledRow(20));
  const HEAD = $derived(scaledRow(32));
  /** Beside the text of a line: its number, and some room at the end. */
  const MARGINS = $derived(scaled(56 + 20));

  let box: HTMLDivElement | undefined = $state();
  let height = $state(0);
  let boxWidth = $state(0);
  let probeWidth = $state(0);
  let scrollTop = $state(0);

  const lines = $derived(view.log?.lines ?? []);
  const letter = $derived(probeWidth / 100);
  const cols = $derived(uiPrefs.wrapLogLines && letter > 0 ? Math.floor((boxWidth - MARGINS) / letter) : null);
  const places = $derived(new LogPlaces(logRows(lines, view.starts, view.folded, cols), LINE, HEAD));
  const range = $derived({
    start: Math.max(0, places.at(scrollTop) - BUFFER_ROWS),
    end: Math.min(places.rows.length, places.at(scrollTop + height) + 1 + BUFFER_ROWS),
  });
  /** As wide as the widest line, drawn or not: the scrollbar stays put. */
  const width = $derived(cols === null ? lines.reduce((max, line) => Math.max(max, line.length), 0) : 0);
  const errorLines = $derived(new Set(view.errors));
  /** The step whose lines are in view, while its head isn't. */
  const stuck = $derived(places.headBefore(scrollTop));

  /** Errors and what was searched for, by where they are in the whole log; at
   *  most one a pixel. */
  const marks = $derived.by(() => {
    const total = Math.max(places.height, height);
    const found = new Map<number, 'error' | 'match'>();
    const add = (line: number, kind: 'error' | 'match') => {
      const step = places.rowOf(line) === undefined ? view.stepOf(line) : undefined;
      const row = places.rowOf(step === undefined ? line : headOf(step));
      if (row !== undefined && total > 0) found.set(Math.round((places.top(row) / total) * height), kind);
    };
    for (const line of view.errors) add(line, 'error');
    for (const { line } of view.matches) add(line, 'match');
    return [...found];
  });

  /** Whether the end was in view before the last change of the log. */
  let atEnd = false;

  function scrollTo(top: number) {
    if (!box) return;
    box.scrollTop = Math.max(0, top);
    onscroll();
  }

  function onscroll() {
    if (!box) return;
    scrollTop = box.scrollTop;
    atEnd = scrollTop + box.clientHeight >= box.scrollHeight - LINE;
  }

  const showEnd = () => scrollTo(places.height - (box?.clientHeight ?? 0));

  /** The first line in view, to search on from. */
  export const topLine = (): number => Math.max(0, places.rows[places.at(scrollTop)]?.line ?? 0);

  $effect.pre(() => {
    if (view.log) untrack(() => view.begin());
  });

  let last: unknown = null;
  $effect(() => {
    const { log } = view;
    if (last && log && atEnd) untrack(showEnd);
    last = log;
  });

  // As lines wrap or no longer do: what is in view stays there.
  let drawn: { cols: number | null; places: LogPlaces } | null = null;
  $effect(() => {
    const before = drawn;
    drawn = { cols, places };
    if (before && before.cols !== cols) untrack(() => keepPlace(before.places));
  });

  function keepPlace(before: LogPlaces) {
    const topOf = (line: number | undefined) => { const row = line === undefined ? undefined : before.rowOf(line); return row === undefined ? null : before.top(row); };
    const marked = [view.currentMatch?.line, view.currentError].find(line => { const top = topOf(line); return top !== null && top >= scrollTop && top < scrollTop + height; });
    if (marked === undefined && atEnd) return showEnd();
    const line = marked ?? before.rows[before.at(scrollTop)]?.line;
    const [from, row] = [topOf(line), line === undefined ? undefined : places.rowOf(line)];
    if (from !== null && row !== undefined) scrollTo(places.top(row) - (from - scrollTop));
  }

  let went: unknown = null;
  $effect(() => {
    const { target } = view;
    if (!target || target === went) return;
    went = target;
    // Once the page is as high as the lines are, which wrap by its width.
    void tick().then(() => {
      if (view.target !== target) return;
      const { to } = target;
      if (to === 'end') showEnd();
      else if ('step' in to) scrollTo(places.top(places.rowOf(headOf(to.step)) ?? 0));
      else scrollTo(places.top(places.rowOf(to.line) ?? 0) - (box?.clientHeight ?? 0) / 3);
    });
  });

  /** Fold or open a step: what is below it moves, and its lines fade in. */
  async function toggle(step: number) {
    const fromTop = box?.querySelector('.stuck')?.contains(document.activeElement);
    const before = places.height;
    const head = places.rowOf(headOf(step)) ?? 0;
    view.toggle(step);
    // Folded from the head that stays at the top: to where it really is.
    if (places.top(head) < scrollTop) scrollTo(places.top(head));
    await tick();
    if (fromTop) box?.querySelector<HTMLElement>(`[data-row="${head}"] .step-head`)?.focus({ preventScroll: true });
    if (!box || motionOff()) return;
    const grown = places.height - before;
    const shift = Math.sign(grown) * Math.min(Math.abs(grown), box.clientHeight);
    const next = places.rows.findIndex(({ line }, i) => i > head && line < 0);
    for (const row of box.querySelectorAll<HTMLElement>('[data-row]')) {
      const at = Number(row.dataset.row);
      if (at <= head) continue;
      const isNew = grown > 0 && (next < 0 || at < next);
      row.animate(isNew ? [{ opacity: 0 }, { opacity: 1 }] : [{ translate: `0 ${-shift}px` }, { translate: '0 0' }], MORPH_TIMING);
    }
  }
</script>

{#snippet head(n: number)}
  {@const step = view.steps[n]}
  {@const open = !view.folded.has(n)}
  {#if view.starts[n] === null}
    <div class="step-head" class:quiet={step.state !== 'running' && step.state !== 'failed'} style="height: {HEAD}px; width: {boxWidth}px;">
      <span class="no-chevron"></span>{@render headContent(n)}
    </div>
  {:else}
    <button class="step-head" class:open aria-expanded={open} style="height: {HEAD}px; width: {boxWidth}px;" onclick={() => toggle(n)}>
      <i class="codicon codicon-chevron-right motion-chevron" class:open></i>{@render headContent(n)}
    </button>
  {/if}
{/snippet}

{#snippet headContent(n: number)}
  {@const step = view.steps[n]}
  <PipelineIcon state={shownState({ ...step, queuedAt: null })} />
  <span class="step-name truncate" use:tooltip={ifCut(step.name)}>{step.name}</span>
  <span class="step-time">{jobTime(step, now)}</span>
{/snippet}

<div class="log-area">
  <!-- Focusable, so the arrow and page keys scroll it. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="log" role="region" aria-label={`${name} ${t('pipelines.log')}`} tabindex="0" bind:this={box} bind:clientHeight={height} bind:clientWidth={boxWidth} {onscroll}>
    <span class="probe" aria-hidden="true" bind:offsetWidth={probeWidth}>{'0'.repeat(100)}</span>
    {#if view.log && lines.length === 0}
      <div class="empty">{t('pipelines.emptyLog')}</div>
    {/if}
    {#if stuck !== null}<div class="stuck">{@render head(stuck)}</div>{/if}
    <div class="log-lines" style="height: {places.height}px; --log-width: {width}ch;">
      <div style="transform: translateY({places.top(range.start)}px);">
        {#each places.rows.slice(range.start, range.end) as { line, start, end }, i (`${line} ${start}`)}
          {#if line < 0}
            <div data-row={range.start + i}>{@render head(headOf(line))}</div>
          {:else}
            <div class="log-line" data-row={range.start + i} class:error={errorLines.has(line)} class:current={line === view.currentError} style="height: {LINE}px;">
              <span class="line-number" aria-hidden="true">{start === 0 ? line + 1 : ''}</span><span class="text">{#each logParts(lines[line], start, end, view.colorsByLine.get(line) ?? [], view.matchesByLine.get(line) ?? [], view.currentMatch) as part}{#if part.classes}<span class={part.classes}>{part.text}</span>{:else}{part.text}{/if}{/each}</span>
            </div>
          {/if}
        {/each}
      </div>
    </div>
  </div>
  {#if marks.length > 0}
    <div class="ruler" aria-hidden="true">{#each marks as [top, kind] (top)}<span class={kind} style="top: {top}px;"></span>{/each}</div>
  {/if}
</div>

<style>
  .log-area {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
  }

  .log {
    flex: 1;
    min-width: 0;
    overflow: auto;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: var(--text-sm);
  }

  .log:focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: -1px;
  }

  .probe { position: absolute; visibility: hidden; pointer-events: none; }

  .empty { padding: 2rem; text-align: center; color: var(--text-secondary); }

  .log-lines { min-width: max(100%, calc(var(--log-width) + 7.6rem)); width: max-content; }

  .log-line {
    display: flex;
    align-items: center;
    white-space: pre;
    tab-size: 8;
    padding-right: 2rem;
  }

  .line-number {
    width: 5.6rem;
    flex-shrink: 0;
    padding-right: 1.6rem;
    text-align: right;
    color: var(--vscode-editorLineNumber-foreground, var(--text-secondary));
    user-select: none;
  }

  .stuck {
    position: sticky;
    top: 0;
    z-index: 1;
    height: 0;
  }

  .step-head {
    position: sticky;
    left: 0;
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0 1.6rem 0 1rem;
    background: var(--bg-primary);
    color: var(--text-primary);
    border-radius: 0;
    font-family: var(--vscode-font-family, sans-serif);
    font-size: var(--text-base);
    text-align: left;
  }

  .step-head.open {
    background: linear-gradient(var(--fill-soft), var(--fill-soft)), var(--bg-primary);
    box-shadow: inset 0 1px 0 var(--border-color), inset 0 -1px 0 var(--border-color);
    font-weight: 600;
  }

  button.step-head:hover { background: linear-gradient(var(--bg-hover), var(--bg-hover)), var(--bg-primary); }
  .step-head:focus-visible { outline: 1px solid var(--accent); outline-offset: -1px; }
  .step-head.quiet { color: var(--text-secondary); }
  .step-head > .codicon, .no-chevron { flex-shrink: 0; width: 1.2rem; font-size: 1.2rem; }
  .step-name { flex: 1; min-width: 0; }

  .step-time {
    color: var(--text-secondary);
    font-size: var(--text-sm);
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

  .match { background: var(--vscode-editor-findMatchHighlightBackground, rgba(234, 92, 0, 0.33)); outline: 1px solid var(--vscode-editor-findMatchHighlightBorder, transparent); }
  .current-match { background: var(--vscode-editor-findMatchBackground, #9e6a03); outline-color: var(--vscode-editor-findMatchBorder, transparent); }

  .bold { font-weight: 700; }
  .dim { opacity: 0.7; }
  .c1 { color: var(--vscode-terminal-ansiBlack, #666666); }
  .c2 { color: var(--vscode-terminal-ansiRed, #cd3131); }
  .c3 { color: var(--vscode-terminal-ansiGreen, #0dbc79); }
  .c4 { color: var(--vscode-terminal-ansiYellow, #b5890b); }
  .c5 { color: var(--vscode-terminal-ansiBlue, #2472c8); }
  .c6 { color: var(--vscode-terminal-ansiMagenta, #bc3fbc); }
  .c7 { color: var(--vscode-terminal-ansiCyan, #11a8cd); }
  .c8 { color: var(--vscode-terminal-ansiWhite, currentColor); }
  .c9 { color: var(--vscode-terminal-ansiBrightBlack, #767676); }
  .c10 { color: var(--vscode-terminal-ansiBrightRed, #f14c4c); }
  .c11 { color: var(--vscode-terminal-ansiBrightGreen, #23d18b); }
  .c12 { color: var(--vscode-terminal-ansiBrightYellow, #c9a227); }
  .c13 { color: var(--vscode-terminal-ansiBrightBlue, #3b8eea); }
  .c14 { color: var(--vscode-terminal-ansiBrightMagenta, #d670d6); }
  .c15 { color: var(--vscode-terminal-ansiBrightCyan, #29b8db); }
  .c16 { color: var(--vscode-terminal-ansiBrightWhite, currentColor); }

  .ruler {
    position: relative;
    flex-shrink: 0;
    width: 1rem;
    border-left: 1px solid var(--border-color);
  }

  .ruler span {
    position: absolute;
    left: 0.2rem;
    right: 0.2rem;
    height: 0.3rem;
    background: var(--status-danger);
  }

  .ruler .match { background: var(--status-warning); outline: none; }
</style>
