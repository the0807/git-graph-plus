<script lang="ts">
  import { touchesReflog } from '../../lib/touches-reflog';
  import { reflogAction, reflogActionColor, reflogActionType, reflogDisplayMessage } from '../../lib/reflog-action';
  import { onHostMessage, requestFromHost, type HostRequest } from '../../lib/utils/host-request';
  import type { ExtensionMessage } from '../../lib/vscode-api';
  import FilterDropdown from './FilterDropdown.svelte';
  import FilterOption from './FilterOption.svelte';
  import SearchField from './SearchField.svelte';
  import BranchMenuSearch from './BranchMenuSearch.svelte';
  import BranchMenuMore from './BranchMenuMore.svelte';
  import { BRANCH_MENU_LIMIT, filterBranchesByName } from '../../lib/branch-menu';
  import { measureColumnWidth } from '../../lib/utils/measure-column';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { onMount, untrack } from 'svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import { t } from '../../lib/i18n/index.svelte';
  import ContextMenu, { type MenuItem } from './ContextMenu.svelte';
  import { MENU_SEPARATOR } from '../../lib/menu';
  import type { ReflogEntry } from '../../lib/types';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import LinkifiedText from './LinkifiedText.svelte';
  import LoadMoreButton from './LoadMoreButton.svelte';

  const vscode = getVsCodeApi();

  let { active = false, onShowInGraph = (_hash: string) => {} }: {
    active?: boolean;
    onShowInGraph?: (hash: string) => void;
  } = $props();

  // ── Data ──────────────────────────────────────────────
  let entries       = $state<ReflogEntry[]>([]);
  let loading       = $state(true);
  let hasMore       = $state(false);
  let loadingMore   = $state(false);
  // The reflog couldn't be read (git failed or the host didn't answer).
  let loadFailed    = $state(false);
  let moreFailed    = $state(false);
  let currentLimit  = $state(200);

  // ── Elapsed column ────────────────────────────────────
  // As wide as the widest elapsed time of the locale ("10mo ago" was cut off
  // in a fixed column). The header is printed in capitals.
  let dateMeasureEl: HTMLDivElement | undefined = $state();
  const dateColWidth = $derived(measureColumnWidth(
    dateMeasureEl,
    [t('reflog.elapsed').toUpperCase(), ...dateFormatStore.relativeWidthSamples('narrow')],
    { min: 60, max: 200, fallback: 100 },
  ));

  // ── Search ────────────────────────────────────────────────
  let query         = $state('');
  let inputEl: HTMLInputElement | undefined = $state();

  // ── Filter ────────────────────────────────────────────────
  let refOpen          = $state(false);
  let actionOpen       = $state(false);
  let selectedRef      = $state('');
  let activeActions    = $state<Set<string>>(new Set());
  let danglingOnly     = $state(false);

  const ACTION_TYPES = ['commit', 'checkout', 'reset', 'rebase', 'merge', 'cherry-pick', 'revert', 'stash', 'pull'] as const;

  let refQuery         = $state('');

  const refMatches = $derived(filterBranchesByName(branchStore.localBranches, refQuery));
  // HEAD, the default, stays whatever is typed.
  const refOptions = $derived(['HEAD', ...refMatches.slice(0, BRANCH_MENU_LIMIT).map(b => b.name)]);

  const refActive = $derived(!!selectedRef && selectedRef !== 'HEAD');
  const actionActive  = $derived(activeActions.size > 0);

  // ── Filtered entries ────────────────────────────────────────
  const filteredEntries = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return entries.filter(entry => {
      if (danglingOnly && !entry.dangling) return false;
      if (activeActions.size > 0) {
        const actionType = reflogActionType(entry.message);
        if (!activeActions.has(actionType)) return false;
      }
      if (q) {
        const haystack = (entry.shortHash + ' ' + entry.message).toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  });

  // ── Menus ────────────────────────────────────────────────
  let contextMenu           = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);

  // ── Loading ──────────────────────────────────────────
  const REFLOG_TIMEOUT_MS = 30_000;
  let request: HostRequest<unknown> | null = null;

  // Ask for `limit` entries of `ref`. Only the latest request's answer is
  // applied: a newer ref or page cancels the older one.
  function requestReflog(ref: string, limit: number) {
    request?.cancel();
    loadFailed = false;
    moreFailed = false;
    const req = requestFromHost('reflogData', requestId => ({ type: 'getReflog', payload: { ref, limit, requestId } }), REFLOG_TIMEOUT_MS);
    request = req;
    // A failed "load more" keeps the entries already shown.
    const fail = () => {
      if (loadingMore) {
        moreFailed = true;
        currentLimit = entries.length; // back to the pages shown
      } else {
        loadFailed = true;
      }
      loading = false;
      loadingMore = false;
    };
    req.promise.then(result => {
      if (result.failed) { fail(); return; }
      loading = false;
      loadingMore = false;
      entries = result.entries;
      hasMore = result.hasMore;
    }, fail);
  }

  function load() {
    if (!selectedRef) selectedRef = 'HEAD';
    if (entries.length === 0) loading = true;
    requestReflog(selectedRef, currentLimit);
  }

  function reloadForRepoSwitch() {
    selectedRef = 'HEAD';
    currentLimit = 200;
    entries = [];
    hasMore = false;
    loading = true;
    loadingMore = false;
    query = '';
    refOpen = false;
    refQuery = '';
    actionOpen = false;
    activeActions = new Set();
    danglingOnly = false;
    requestReflog(selectedRef, currentLimit);
  }

  function pickRef(ref: string) {
    refOpen = false;
    refQuery = '';
    if (selectedRef !== ref) changeRef(ref);
  }

  function changeRef(ref: string) {
    selectedRef = ref;
    currentLimit = 200;
    entries = [];
    loading = true;
    loadingMore = false;
    requestReflog(ref, 200);
  }

  function loadMore() {
    loadingMore = true;
    currentLimit += 200;
    requestReflog(selectedRef || 'HEAD', currentLimit);
  }

  // Only react to `active` toggling. Without untrack(), reading selectedRef
  // and currentLimit inside load() makes the effect auto-subscribe to them,
  // so changeRef/loadMore would fire a second duplicate getReflog message
  // and the racing responses could overwrite each other.
  $effect(() => { if (active) untrack(() => load()); });

  onMount(() => {
    function handleMessage(msg: ExtensionMessage) {
      if (msg.type === 'repoChanged' && msg.payload.what !== 'status') {
        // A save doesn't touch the reflog.
        if (active) {
          if (msg.payload?.what === 'repo') reloadForRepoSwitch();
          else load();
        }
      } else if (msg.type === 'operationComplete') {
        if (active && touchesReflog(msg.payload.operation)) load();
      }
    }
    const stopListening = onHostMessage(handleMessage);
    return () => { stopListening(); request?.cancel(); };
  });

  function clearSearch() {
    query = '';
    inputEl?.focus();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (refOpen)    { refOpen = false; }
      else if (actionOpen) { actionOpen = false; }
      else if (query) { clearSearch(); }
      else { inputEl?.blur(); }
    }
  }

  // ── Filter ────────────────────────────────────────────────
  function toggleAction(action: string) {
    const next = new Set(activeActions);
    if (next.has(action)) next.delete(action); else next.add(action);
    activeActions = next;
  }

  // ── Context menu ────────────────────────────────────────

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
  function handleRowKeydown(e: KeyboardEvent, entry: ReflogEntry) {
    const row = e.currentTarget as HTMLElement;
    if (e.key === 'Enter') {
      e.preventDefault();
      onShowInGraph(entry.hash);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    let next = e.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling;
    while (next && !next.classList.contains('reflog-row')) {
      next = e.key === 'ArrowDown' ? next.nextElementSibling : next.previousElementSibling;
    }
    (next as HTMLElement | null)?.focus();
  }

  // The mouse's Enter. A double-click on a link in the message is the link's.
  function handleRowDblClick(e: MouseEvent, entry: ReflogEntry) {
    if ((e.target as Element).closest('a, button')) return;
    onShowInGraph(entry.hash);
  }

  function openContextMenu(e: MouseEvent, entry: ReflogEntry) {
    e.preventDefault();
    e.stopPropagation();
    const items: MenuItem[] = [];

    items.push(
      { label: t('reflog.showInGraph'), action: () => { onShowInGraph(entry.hash); } },
      MENU_SEPARATOR,
      // Recovering a lost commit usually means pinning a branch to it; the
      // modal itself is mounted in App, so it opens over the reflog view too.
      { label: t('graph.createBranchHere'), action: () => { modalStore.openCreateBranch(entry.hash); } },
      MENU_SEPARATOR,
      { label: t('reflog.resetTo', { selector: entry.selector }), action: () => { modalStore.openReset(entry.hash, 'hard'); } },
      MENU_SEPARATOR,
      { label: t('graph.checkoutCommit'), action: () => { modalStore.openCheckoutCommit(entry.hash, true); } },
      MENU_SEPARATOR,
      { label: t('graph.copySHA'), action: () => vscode.postMessage({ type: 'copyToClipboard', payload: { text: entry.hash } }) },
    );
    contextMenu = { x: e.clientX, y: e.clientY, items };
  }
</script>

{#snippet moreRow()}
  {#if moreFailed}
    <div class="reflog-more-failed">{t('common.loadFailed')}</div>
  {/if}
  {#if hasMore}
    <LoadMoreButton label={t('reflog.loadMore')} loading={loadingMore} onclick={loadMore} />
  {/if}
{/snippet}

<!-- ── Wrapper ───────────────────────────────────────────── -->
<div class="reflog-wrapper" style="--date-col-width: {dateColWidth}px;">
<div class="col-date date-measure" aria-hidden="true" bind:this={dateMeasureEl}></div>

<!-- ── Search bar and filters ──────────────────────────────────── -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="search-bar" role="group" onkeydown={handleKeydown}>
  <SearchField bind:value={query} bind:inputEl placeholder={t('reflog.searchPlaceholder')} noResults={!!query && filteredEntries.length === 0 && entries.length > 0}>
    {#if query || actionActive || danglingOnly}
      <span class="search-count" class:empty={filteredEntries.length === 0}>
        {#if filteredEntries.length === 0}
          {t('search.noResults')}
        {:else if query}
          {t('reflog.matchCount', { n: filteredEntries.length })}
        {:else}
          {filteredEntries.length} / {entries.length}
        {/if}
      </span>
      {#if query}
        <button class="nav-btn close-btn" onclick={clearSearch} aria-label={t('search.clear')} use:tooltip={t('search.clear')}>
          <i class="codicon codicon-close"></i>
        </button>
      {/if}
    {/if}
  </SearchField>

  <FilterDropdown bind:open={refOpen} icon="codicon-git-branch" label={selectedRef} active={refActive} tooltip={t('reflog.filterRef')} tall>
    <BranchMenuSearch bind:value={refQuery} />
    {#each refOptions as ref (ref)}
      <button
        class="dd-item"
        class:active={selectedRef === ref}
        onclick={() => pickRef(ref)}
      >
        <span class="dd-radio" class:checked={selectedRef === ref}></span>
        <span class="dd-ref-name">{ref}</span>
      </button>
    {/each}
    <BranchMenuMore total={refMatches.length} />
  </FilterDropdown>

  <FilterDropdown bind:open={actionOpen} icon="codicon-list-filter" label={t('reflog.filterAction')} active={actionActive} count={activeActions.size} tooltip={t('reflog.filterAction')}>
    <FilterOption checked={activeActions.size === 0} onclick={() => { activeActions = new Set(); }}>
      {t('reflog.filterAll')}
    </FilterOption>
    <div class="dd-sep"></div>
    {#each ACTION_TYPES as action}
      {@const color = reflogActionColor(action)}
      <FilterOption checked={activeActions.has(action)} onclick={() => toggleAction(action)}>
        <span class="action-dot-sm" style="background: {color}"></span>
        {action}
      </FilterOption>
    {/each}
  </FilterDropdown>

  <!-- Lost commits toggle -->
  <button
    class="square-btn toggle-btn"
    class:active={danglingOnly}
    onclick={() => { danglingOnly = !danglingOnly; }}
    aria-label={t('reflog.filterDanglingOnly')}
    use:tooltip={t('reflog.filterDanglingOnly')}
  >
    <i class="codicon codicon-warning"></i>
  </button>
</div>

<!-- ── List ─────────────────────────────────────────── -->
<div class="reflog-container">
  {#if loading}
    <div class="empty-state reflog-empty"><span class="spinner"></span> {t('reflog.loading')}</div>
  {:else if loadFailed}
    <div class="empty-state reflog-empty">{t('common.loadFailed')}</div>
  {:else if filteredEntries.length === 0}
    <div class="empty-state reflog-empty">
      {entries.length === 0 ? t('reflog.empty') : t('reflog.noMatches')}
    </div>
    <!-- Older entries may match the filter: they must stay reachable. -->
    {@render moreRow()}
  {:else}
    <div class="reflog-list" role="listbox" aria-label={t('toolbar.log')}>
      <div class="reflog-header">
        <div class="col-idx">#</div>
        <div class="col-action">{t('reflog.action')}</div>
        <div class="col-subaction">{t('reflog.subAction')}</div>
        <div class="col-description">{t('graph.description')}</div>
        <div class="col-hash">{t('graph.sha')}</div>
        <div class="col-date">{t('reflog.elapsed')}</div>
      </div>

      {#each filteredEntries as entry (entry.selector)}
        {@const action = reflogAction(entry.message)}
        {@const displayMsg = reflogDisplayMessage(entry.message)}
        {@const idxLabel = entry.selector.match(/\{(\d+)\}/)?.[1] ?? '0'}
        <div
          class="reflog-row"
          class:dangling={entry.dangling}
          class:selected={isSelected(entry)}
          oncontextmenu={(e) => openContextMenu(e, entry)}
          ondblclick={(e) => handleRowDblClick(e, entry)}
          onkeydown={(e) => handleRowKeydown(e, entry)}
          onfocus={() => { focusSelector = entry.selector; selected = { selector: entry.selector, hash: entry.hash }; }}
          role="option"
          aria-selected={isSelected(entry)}
          tabindex={entry.selector === tabSelector ? 0 : -1}
        >
          <div class="col-idx">{idxLabel}</div>
          <div class="col-action">
            <span class="action-dot" style="background: {action.color}"></span>
            <span class="action-type">{action.type}</span>
          </div>
          <div class="col-subaction">
            {#if action.subType}
              <span class="sub-action-tag {action.subType}">
                {action.subType === 'amend' ? t('reflog.amend') : action.subType}
              </span>
            {:else}
              <span class="sub-action-none">-</span>
            {/if}
          </div>
          <div class="col-description">
            {#if entry.dangling}
              <i class="codicon codicon-warning dangling-icon" use:tooltip={t('reflog.danglingTooltip')}></i>
            {/if}
            <span class="reflog-msg truncate" use:tooltip={entry.message}><LinkifiedText text={displayMsg} /></span>
          </div>
          <div class="col-hash" use:tooltip={entry.hash}>{entry.shortHash}</div>
          <div class="col-date" use:tooltip={dateFormatStore.long(entry.date)}>{dateFormatStore.relative(entry.date, 'narrow')}</div>
        </div>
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
    padding: 8px 0 0;
    text-align: center;
    color: var(--vscode-errorForeground);
  }

  /* ── Wrapper ──────────────────────────────────────────── */
  .reflog-wrapper {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }

  /* ── Lost commits toggle ────────────────────────── */
  /* Dangling commits: the warning color, not the usual focus blue. */
  .toggle-btn:hover:not(:disabled) {
    color: var(--vscode-editorWarning-foreground, #ff9800);
    border-color: var(--vscode-editorWarning-foreground, #ff9800);
  }

  .toggle-btn.active {
    color: var(--vscode-editorWarning-foreground, #ff9800);
    border-color: var(--vscode-editorWarning-foreground, #ff9800);
    background: color-mix(in srgb, var(--vscode-editorWarning-foreground, #ff9800) 12%, transparent);
  }

  /* ── Dropdowns ───────────────────────────────────────── */

  .dd-ref-name {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 12px;
  }

  .dd-radio {
    width: 14px;
    height: 14px;
    border: 1px solid var(--text-secondary);
    border-radius: 50%;
    flex-shrink: 0;
    position: relative;
  }

  .dd-radio.checked {
    border-color: var(--vscode-button-background, #0078d4);
  }

  .dd-radio.checked::after {
    content: '';
    position: absolute;
    inset: 3px;
    background: var(--vscode-button-background, #0078d4);
    border-radius: 50%;
  }

  .action-dot-sm {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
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
    padding: 32px;
    text-align: center;
  }

  /* ── Header ───────────────────────────────────────────── */
  .reflog-header {
    display: flex;
    align-items: center;
    height: 32px;
    border-bottom: 1px solid var(--border-color);
    background: var(--bg-secondary);
    flex-shrink: 0;
    text-transform: uppercase;
    color: var(--text-secondary);
    font-size: 0.9em;
    font-weight: 600;
    user-select: none;
    position: sticky;
    top: 0;
    z-index: 10;
  }

  /* ── Row ─────────────────────────────────────────────── */
  .reflog-list {
    flex: 1;
    overflow-y: auto;
    overflow-x: hidden;
    position: relative;
  }

  .reflog-row {
    display: flex;
    align-items: center;
    height: 28px;
    border-bottom: 1px solid var(--border-color);
    position: relative;
    cursor: pointer;
    user-select: none;
    transition: background 0.08s;
    /* Load more keeps every entry in the DOM: rows off screen skip layout and
       paint, sized by their fixed height meanwhile. */
    content-visibility: auto;
    contain-intrinsic-size: auto 28px;
  }

  .reflog-row:hover { background: var(--bg-hover); }
  .reflog-row:focus-visible {
    outline: 1px solid var(--vscode-focusBorder);
    outline-offset: -1px;
  }

  .reflog-row.dangling {
    background: color-mix(in srgb, var(--vscode-editorWarning-foreground, #ff9800) 8%, transparent);
  }

  .reflog-row.dangling::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--vscode-editorWarning-foreground, #ff9800);
  }

  .reflog-row.dangling:hover {
    background: color-mix(in srgb, var(--vscode-editorWarning-foreground, #ff9800) 14%, transparent);
  }

  .reflog-row.selected,
  .reflog-row.selected:hover {
    background: var(--bg-selected);
    color: var(--text-selected);
  }

  .reflog-row.selected :is(.col-idx, .action-type, .col-hash, .col-date) {
    color: var(--text-selected);
  }

  .dangling-icon {
    color: var(--vscode-editorWarning-foreground, #ff9800);
    font-size: 1em;
    line-height: 1;
    flex-shrink: 0;
    margin-right: 4px;
    transform: translateY(1px);
  }

  /* ── Columns ───────────────────────────────────────────── */
  .col-idx {
    width: 30px;
    flex-shrink: 0;
    padding: 0 10px 0 6px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 1em;
    color: var(--text-secondary);
    text-align: right;
    opacity: 0.7;
  }

  .col-action {
    width: 120px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 5px 0 10px;
    overflow: hidden;
  }

  .col-subaction {
    width: 100px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    padding: 0 10px 0 5px;
    overflow: hidden;
  }

  .col-description {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    padding: 0 10px;
    overflow: hidden;
  }

  .col-hash {
    width: 75px;
    flex-shrink: 0;
    padding: 0 10px;
    font-family: var(--vscode-editor-font-family, monospace);
    color: var(--text-secondary);
    /* Large repos abbreviate hashes to 10-12 chars; clip so they never spill
       into the date column. */
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .reflog-header .col-hash {
    font-family: inherit;
  }

  .col-date {
    width: var(--date-col-width, 100px);
    flex-shrink: 0;
    padding: 0 10px;
    color: var(--text-secondary);
    white-space: nowrap;
    /* Right-aligned like the graph's date column so times line up. */
    text-align: right;
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Hidden twin of an elapsed cell, used only to measure the column width. */
  .col-date.date-measure {
    position: absolute;
    top: 0;
    left: 0;
    width: auto;
    overflow: visible;
    visibility: hidden;
    pointer-events: none;
  }

  .action-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .action-type {
    color: var(--vscode-foreground);
    font-size: inherit;
    font-weight: 400;
    text-transform: capitalize;
    flex-shrink: 0;
  }

  .sub-action-tag {
    font-size: 0.95em;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--vscode-badge-background);
    color: var(--vscode-badge-foreground);
    text-transform: lowercase;
    opacity: 0.7;
    line-height: 1.2;
    white-space: nowrap;
    border: 1px solid transparent;
  }

  /* Sub-action Groups */
  /* 1. Edit (Muted Orange) - Modifying content/message */
  .sub-action-tag.amend,
  .sub-action-tag.reword,
  .sub-action-tag.edit {
    background: color-mix(in srgb, var(--status-attention) 12%, transparent);
    color: var(--status-attention);
    border-color: color-mix(in srgb, var(--status-attention) 20%, transparent);
    opacity: 1;
  }

  /* 2. Combine (Muted Purple) - Structural changes */
  .sub-action-tag.squash,
  .sub-action-tag.fixup {
    background: color-mix(in srgb, var(--status-purple) 12%, transparent);
    color: var(--status-purple);
    border-color: color-mix(in srgb, var(--status-purple) 20%, transparent);
    opacity: 1;
  }

  /* 3. Integrate (Muted Cyan) - External input */
  .sub-action-tag.merge,
  .sub-action-tag.cherry-pick,
  .sub-action-tag.revert {
    background: color-mix(in srgb, var(--action-cyan) 12%, transparent);
    color: var(--action-cyan);
    border-color: color-mix(in srgb, var(--action-cyan) 20%, transparent);
    opacity: 1;
  }

  /* 4. Standard Progress (Grey/Neutral) - Lifecycle/Flow */
  .sub-action-tag.initial,
  .sub-action-tag.resume,
  .sub-action-tag.pick,
  .sub-action-tag.start,
  .sub-action-tag.finish,
  .sub-action-tag.continue {
    background: color-mix(in srgb, var(--vscode-foreground, #cccccc) 10%, transparent);
    color: var(--text-secondary);
    border-color: color-mix(in srgb, var(--vscode-foreground, #cccccc) 15%, transparent);
    opacity: 0.8;
  }

  /* 5. Abort/Danger (Muted Red) */
  .sub-action-tag.abort {
    background: color-mix(in srgb, var(--status-danger) 10%, transparent);
    color: var(--vscode-errorForeground, #f44336);
    border-color: color-mix(in srgb, var(--status-danger) 20%, transparent);
    opacity: 1;
  }

  .sub-action-none {
    opacity: 0.4;
    padding-left: 6px;
    font-size: inherit;
  }

  .reflog-msg {
    flex: 1;
    min-width: 0;
  }
</style>
