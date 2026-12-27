<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { reflogAction, reflogDisplayMessage } from '../../lib/reflog-action';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import type { ReflogEntry } from '../../lib/types';
  import LinkifiedText from './LinkifiedText.svelte';

  // A reflog entry. The columns' rules are in Reflog, as the header has them too.

  interface Props {
    entry: ReflogEntry;
    selected: boolean;
    /** Whether Tab stops here (one row at a time does). */
    tabStop: boolean;
    onFocus: () => void;
    onMenu: (e: MouseEvent) => void;
    onShowInGraph: (hash: string) => void;
  }

  let { entry, selected, tabStop, onFocus, onMenu, onShowInGraph }: Props = $props();

  const action = $derived(reflogAction(entry.message));
  const displayMsg = $derived(reflogDisplayMessage(entry.message));
  const idxLabel = $derived(entry.selector.match(/\{(\d+)\}/)?.[1] ?? '0');

  function handleKeydown(e: KeyboardEvent) {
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
  function handleDblClick(e: MouseEvent) {
    if ((e.target as Element).closest('a, button')) return;
    onShowInGraph(entry.hash);
  }
</script>

<div
  class="reflog-row"
  class:dangling={entry.dangling}
  class:selected
  oncontextmenu={onMenu}
  ondblclick={handleDblClick}
  onkeydown={handleKeydown}
  onfocus={onFocus}
  role="option"
  aria-selected={selected}
  tabindex={tabStop ? 0 : -1}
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

<style>
  .reflog-row {
    display: flex;
    align-items: center;
    height: 28px;
    border-bottom: 1px solid var(--border-color);
    position: relative;
    cursor: pointer;
    user-select: none;
    transition: background var(--motion-hover);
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

  .dangling-icon {
    color: var(--vscode-editorWarning-foreground, #ff9800);
    font-size: 1em;
    line-height: 1;
    flex-shrink: 0;
    margin-right: 4px;
    transform: translateY(1px);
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
