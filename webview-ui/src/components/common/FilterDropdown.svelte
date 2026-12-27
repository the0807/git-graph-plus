<script lang="ts">
  // A filter button over a menu, as in the search bar and the reflog. The
  // owner keeps `open` (to close it on Escape or a repo switch) and fills the
  // menu with FilterOption entries, other `.dd-item` buttons and `.dd-sep` lines.
  import type { Snippet } from 'svelte';
  import { dismissOutside } from '../../lib/actions/dismiss-outside';
  import { tooltip } from '../../lib/actions/tooltip';
  import { leaveCopy } from '../../lib/leave-copy';

  interface Props {
    open: boolean;
    icon: string;
    label: string;
    /** A filter is set: the button is highlighted. */
    active: boolean;
    /** How many values are picked, shown as a badge while active. */
    count?: number;
    tooltip: string;
    /** No room for the label: the icon stands for it. */
    compact?: boolean;
    /** A long, scrolling list (branches). */
    tall?: boolean;
    /** The button is at the left of the screen: the menu begins where it does. */
    fromLeft?: boolean;
    children: Snippet;
  }

  let { open = $bindable(), icon, label, active, count, tooltip: tip, compact = false, tall = false, fromLeft = false, children }: Props = $props();

  const MARGIN = 8;
  let menu: HTMLDivElement | undefined = $state();
  let wrap: HTMLDivElement | undefined = $state();
  /** Where the open menu is on screen: it ends where the button does or, without
   *  the room for that, begins where the button does. It stays there while a
   *  choice in it resizes the button. */
  let opened: { side: 'left' | 'right'; at: number } | null = null;
  let place = $state('');
  $effect(() => {
    void [label, active, count, compact];
    if (!menu || !wrap) {
      opened = null;
      return;
    }
    const { left, right } = wrap.getBoundingClientRect();
    const width = menu.offsetWidth;
    opened ??= !fromLeft && right - width >= MARGIN ? { side: 'right', at: right }
      : { side: 'left', at: Math.max(MARGIN, Math.min(left, window.innerWidth - MARGIN - width)) };
    place = opened.side === 'right' ? `right: ${right - opened.at}px;`
      : `left: ${opened.at - left}px; max-width: min(420px, ${window.innerWidth - MARGIN - opened.at}px);`;
  });
</script>

<div class="filter-wrap" bind:this={wrap} use:dismissOutside={open ? () => { open = false; } : null}>
  <button class="filter-btn" class:active aria-label={compact ? [label, active && count].filter(Boolean).join(' ') : undefined} aria-haspopup="true" aria-expanded={open} onclick={() => { open = !open; }} use:tooltip={tip}>
    <i class="codicon {icon} filter-btn-icon"></i>
    {#if !compact || (active && count)}
      <span class="filter-label">
        {#if !compact}<span class="truncate">{label}</span>{/if}
        {#if active && count}<span class="filter-count">{count}</span>{/if}
      </span>
    {/if}
    <!-- The count takes its place, for the button to keep its width. -->
    {#if !(compact && active && count)}<i class="codicon {open ? 'codicon-chevron-up' : 'codicon-chevron-down'} chevron"></i>{/if}
  </button>

  {#if open}
    <div class="dropdown motion-popup" out:leaveCopy class:tall bind:this={menu} style={place}>
      {@render children()}
    </div>
  {/if}
</div>

<style>
  .filter-wrap {
    position: relative;
    flex-shrink: 0;
  }

  .filter-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 30px;
    padding: 0 8px;
    background: transparent;
    color: var(--text-secondary);
    border: 1px solid var(--border-color);
    border-radius: 6px;
    font-size: inherit;
    font-family: inherit;
    cursor: pointer;
    white-space: nowrap;
    transition: color var(--motion-hover), border-color var(--motion-hover);
    max-width: 140px;
  }

  .filter-btn:hover {
    color: var(--text-primary);
    border-color: var(--vscode-focusBorder, #007fd4);
  }

  .filter-btn.active {
    color: var(--vscode-focusBorder, #007fd4);
    border-color: var(--vscode-focusBorder, #007fd4);
  }

  .filter-btn-icon { font-size: 13px; flex-shrink: 0; }

  .filter-label {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .chevron { font-size: 12px; opacity: 0.7; flex-shrink: 0; }

  .filter-count {
    background: var(--vscode-focusBorder, #007fd4);
    color: var(--vscode-button-foreground, #fff);
    border-radius: 8px;
    padding: 0 5px;
    font-size: 10px;
    line-height: 16px;
    height: 16px;
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
  }

  .dropdown {
    position: absolute;
    top: calc(100% + 4px);
    background: var(--vscode-menu-background, #252526);
    border: 1px solid var(--vscode-menu-border, #454545);
    border-radius: 6px;
    padding: 4px 0;
    min-width: 160px;
    z-index: 100;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .dropdown {
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
  }

  /* As wide as its longest name, which its button would not leave room for. */
  .dropdown.tall {
    min-width: 200px;
    width: max-content;
    max-width: min(420px, calc(100vw - 20px));
    max-height: 320px;
    overflow-y: auto;
  }

  .dropdown :global(.dd-item) {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 5px 12px;
    background: transparent;
    border: none;
    color: var(--text-secondary);
    font-size: inherit;
    font-family: inherit;
    cursor: pointer;
    text-align: left;
  }

  .dropdown :global(.dd-item:hover) {
    background: var(--vscode-menu-selectionBackground, rgba(255,255,255,0.1));
    color: var(--text-primary);
  }

  .dropdown :global(.dd-item.active) {
    color: var(--text-primary);
  }

  .dropdown :global(.dd-sep) {
    height: 1px;
    background: var(--border-color);
    margin: 3px 0;
  }
</style>
