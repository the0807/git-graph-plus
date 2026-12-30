<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { buildReflogMenu } from '../../lib/reflog-menu';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { touchesReflog } from '../../lib/touches-reflog';
  import type { ReflogEntry } from '../../lib/types';
  import { onHostMessage } from '../../lib/utils/host-request';
  import { followArrivals } from '../../lib/utils/list-motion.svelte';
  import { measureColumnWidth } from '../../lib/utils/measure-column';
  import { hashWidthSamples } from '../../lib/utils/hash-abbrev.svelte';
  import { ReflogEntries } from '../../lib/utils/reflog-entries.svelte';
  import { ReflogFilter } from '../../lib/utils/reflog-filter.svelte';
  import type { ExtensionMessage } from '../../lib/vscode-api';
  import ContextMenu, { type MenuItem } from './ContextMenu.svelte';
  import LoadMoreButton from './LoadMoreButton.svelte';
  import ReflogFilterBar from './ReflogFilterBar.svelte';
  import ReflogRow from './ReflogRow.svelte';
  import { scaled } from '../../lib/ui-scale.svelte';

  let { active = false, onShowInGraph = (_hash: string) => {} }: {
    active?: boolean;
    onShowInGraph?: (hash: string) => void;
  } = $props();

  const log = new ReflogEntries();
  const filter = new ReflogFilter();
  const filteredEntries = $derived(filter.apply(log.entries));
  let list: HTMLDivElement | undefined = $state();
  // A new entry gives every other one another selector.
  followArrivals({ pane: () => list, ids: () => filteredEntries.map(e => `${e.date} ${e.hash} ${e.message}`), source: () => log.entries });
  let contextMenu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);

  // ── Elapsed column ────────────────────────────────────
  // As wide as the widest elapsed time of the locale ("10mo ago" was cut off
  // in a fixed column). The header is printed in capitals.
  let dateMeasureEl: HTMLDivElement | undefined = $state();
  const dateColWidth = $derived(measureColumnWidth(
    dateMeasureEl,
    [t('reflog.elapsed').toUpperCase(), ...dateFormatStore.relativeWidthSamples()],
    { min: scaled(60), max: scaled(200), fallback: scaled(100) },
  ));
  // As wide as the hashes, like the graph's.
  let hashMeasureEl: HTMLDivElement | undefined = $state();
  const hashColWidth = $derived(measureColumnWidth(
    hashMeasureEl,
    [t('graph.sha'), ...hashWidthSamples(log.entries.map(e => e.shortHash))],
    { min: scaled(50), max: scaled(200), fallback: scaled(75) },
  ));

  // Only react to `active` toggling. Without untrack(), reading the
  // ref and the limit inside load() makes the effect auto-subscribe to them,
  // so open/loadMore would fire a second duplicate getReflog message
  // and the racing responses could overwrite each other.
  $effect(() => { if (active) untrack(() => log.load()); });

  onMount(() => {
    function handleMessage(msg: ExtensionMessage) {
      if (msg.type === 'repoChanged' && msg.payload.what !== 'status') {
        // A save doesn't touch the reflog.
        if (active) {
          if (msg.payload?.what === 'repo') { filter.reset(); log.open('HEAD'); }
          else log.load();
        }
      } else if (msg.type === 'operationComplete') {
        if (active && touchesReflog(msg.payload.operation)) log.load();
      }
    }
    const stopListening = onHostMessage(handleMessage);
    return () => { stopListening(); log.cancel(); };
  });

  // One row takes Tab focus at a time (the last one focused, else the first);
  // the arrow keys move between rows, Enter shows the entry in the graph, and
  // the Menu key or Shift+F10 opens its context menu (the browser sends a
  // contextmenu event to the focused row).
  let focusSelector = $state<string | null>(null);
  // The entry clicked or stepped to, highlighted like the graph's selected
  // row. By hash too: a new entry shifts every selector, and HEAD@{1} then
  // names another commit.
  let selected = $state<{ selector: string; hash: string } | null>(null);
  const isSelected = (entry: ReflogEntry) => entry.selector === selected?.selector && entry.hash === selected.hash;
  const tabSelector = $derived(
    filteredEntries.some(e => e.selector === focusSelector) ? focusSelector : filteredEntries[0]?.selector ?? null,
  );

  function openContextMenu(e: MouseEvent, entry: ReflogEntry) {
    e.preventDefault();
    e.stopPropagation();
    contextMenu = { x: e.clientX, y: e.clientY, items: buildReflogMenu(entry, onShowInGraph) };
  }
</script>

{#snippet moreRow()}
  {#if log.moreFailed}
    <div class="reflog-more-failed">{t('common.loadFailed')}</div>
  {/if}
  {#if log.hasMore}
    <LoadMoreButton label={t('reflog.loadMore')} loading={log.loadingMore} onclick={log.loadMore} />
  {/if}
{/snippet}

<!-- ── Wrapper ───────────────────────────────────────────── -->
<div class="reflog-wrapper" style="--hash-col-width: {hashColWidth}px; --date-col-width: {dateColWidth}px; --index-digits: {String(log.entries.length).length};">
<div class="col-hash width-measure" aria-hidden="true" bind:this={hashMeasureEl}></div>
<div class="col-date width-measure" aria-hidden="true" bind:this={dateMeasureEl}></div>

<!-- ── Search bar and filters ──────────────────────────────────── -->
<ReflogFilterBar
  {filter}
  selectedRef={log.ref}
  onPickRef={(ref) => log.open(ref)}
  shownCount={filteredEntries.length}
  totalCount={log.entries.length}
/>

<!-- ── List ─────────────────────────────────────────── -->
<div class="reflog-container">
  {#if log.loading}
    <div class="empty-state reflog-empty motion-wait"><span class="spinner"></span> {t('reflog.loading')}</div>
  {:else if log.loadFailed}
    <div class="empty-state reflog-empty">{t('common.loadFailed')}</div>
  {:else if filteredEntries.length === 0}
    <div class="empty-state reflog-empty">
      {log.entries.length === 0 ? t('reflog.empty') : t('reflog.noMatches')}
    </div>
    <!-- Older log.entries may match the filter: they must stay reachable. -->
    {@render moreRow()}
  {:else}
    <div class="reflog-list motion-content" bind:this={list} role="listbox" aria-label={t('toolbar.log')}>
      <div class="reflog-header list-header">
        <div class="col-idx">#</div>
        <div class="col-action">{t('reflog.action')}</div>
        <div class="col-subaction">{t('reflog.subAction')}</div>
        <div class="col-description">{t('graph.description')}</div>
        <div class="col-hash">{t('graph.sha')}</div>
        <div class="col-date">{t('reflog.elapsed')}</div>
      </div>

      {#each filteredEntries as entry (entry.selector)}
        <ReflogRow
          {entry}
          selected={isSelected(entry)}
          tabStop={entry.selector === tabSelector}
          onFocus={() => { focusSelector = entry.selector; selected = { selector: entry.selector, hash: entry.hash }; }}
          onMenu={(e) => openContextMenu(e, entry)}
          {onShowInGraph}
        />
      {/each}

      {@render moreRow()}
    </div>
  {/if}
</div>

<!-- ── Context menu ──────────────────────────── -->
{#if contextMenu}
  <ContextMenu
    x={contextMenu.x}
    y={contextMenu.y}
    items={contextMenu.items}
    onClose={() => { contextMenu = null; }}
  />
{/if}

</div><!-- /reflog-wrapper -->

<style>
  .reflog-more-failed {
    padding: 0.8rem 0 0;
    text-align: center;
    color: var(--status-danger);
  }

  /* ── Wrapper ──────────────────────────────────────────── */
  .reflog-wrapper {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }

  /* ── List container ─────────────────────────────────── */
  .reflog-container {
    display: flex;
    flex-direction: column;
    flex: 1;
    overflow: hidden;
  }

  /* The global .empty-state, sized to its text: the load-more row can follow. */
  .reflog-empty {
    height: auto;
    padding: 3.2rem;
    text-align: center;
  }

  /* ── Header ───────────────────────────────────────────── */
  /* ── Row ─────────────────────────────────────────────── */
  .reflog-list {
    flex: 1;
    overflow-y: auto;
    overflow-x: hidden;
    position: relative;
  }

  .reflog-wrapper :global(.reflog-row.selected :is(.col-idx, .action-type, .col-hash, .col-date)) {
    color: var(--text-selected);
  }

  /* ── Columns ───────────────────────────────────────────── */
  .reflog-wrapper :global(.col-idx) {
    box-sizing: border-box;
    width: max(3rem, calc(var(--index-digits) * 1ch + 1.6rem));
    flex-shrink: 0;
    padding: 0 1rem 0 0.6rem;
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
    text-align: right;
  }

  .reflog-wrapper :global(.col-action) {
    width: 12rem;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0 0.5rem 0 1rem;
    overflow: hidden;
  }

  .reflog-wrapper :global(.col-subaction) {
    width: 10rem;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    padding: 0 1rem 0 0.5rem;
    overflow: hidden;
  }

  .reflog-wrapper :global(.col-description) {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    padding: 0 1rem;
    overflow: hidden;
  }

  .reflog-wrapper :global(.col-hash) {
    width: var(--hash-col-width, 7.5rem);
    flex-shrink: 0;
    padding: 0 0.4rem;
    font-size: var(--text-sm);
    font-family: var(--vscode-editor-font-family, monospace);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .reflog-wrapper :global(.reflog-header :is(.col-hash, .col-date)) {
    font: inherit;
  }

  .reflog-wrapper :global(.col-date) {
    width: var(--date-col-width, 100px);
    flex-shrink: 0;
    padding: 0 1rem 0 0.4rem;
    font-size: var(--text-sm);
    white-space: nowrap;
    /* Right-aligned like the graph's date column so times line up. */
    text-align: right;
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Hidden twin of a cell, used only to measure the column width. */
  .reflog-wrapper > .width-measure {
    position: absolute;
    top: 0;
    left: 0;
    width: auto;
    overflow: visible;
    visibility: hidden;
    pointer-events: none;
  }

  /* The description keeps some room: the columns it can do without go. */
  @container page (max-width: 56rem) {
    .reflog-wrapper :global(.col-subaction) { display: none; }
  }

  @container page (max-width: 42rem) {
    .reflog-wrapper :global(.col-hash) { display: none; }
  }
</style>
