<script lang="ts">
  // A filter button over a menu, as in the search bar and the reflog. The
  // owner keeps `open` (to close it on Escape or a repo switch) and fills the
  // menu with FilterOption entries, other `.dd-item` buttons and `.dd-sep` lines.
  import type { Snippet } from 'svelte';
  import { dismissOutside } from '../../lib/actions/dismiss-outside';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { leaveCopy } from '../../lib/leave-copy';
  import { menuItemForKey } from '../../lib/menu-keys';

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

  let button: HTMLButtonElement | undefined = $state();

  /** The arrows move in the open menu, and not the graph's selection. Esc, with
   *  which the owner closes it, gives the focus back to the button. */
  function handleKeydown(e: KeyboardEvent) {
    if (!open || !menu) return;
    const active = document.activeElement as HTMLElement | null;
    if (e.key === 'Escape') {
      if (menu.contains(active)) button?.focus();
      return;
    }
    // In the search field these move the caret.
    if (active instanceof HTMLInputElement && (e.key === 'Home' || e.key === 'End')) return;
    const next = menuItemForKey(e.key, [...menu.querySelectorAll<HTMLElement>('input, button:not(:disabled)')], active);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    next.focus();
  }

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
      : `left: ${opened.at - left}px; max-width: min(42rem, ${window.innerWidth - MARGIN - opened.at}px);`;
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="filter-wrap" onkeydown={handleKeydown} bind:this={wrap} use:dismissOutside={open ? () => { open = false; } : null}>
  <button bind:this={button} class="filter-btn" class:active class:compact aria-label={compact ? [label, active && count].filter(Boolean).join(' ') : undefined} aria-haspopup="true" aria-expanded={open} onclick={() => { open = !open; }} use:tooltip={!compact && tip === label ? ifCut(tip) : tip}>
    <i class="codicon {icon} filter-btn-icon"></i>
    {#if !compact || (active && count)}
      <span class="filter-label">
        {#if !compact}<span class="truncate">{label}</span>{/if}
        {#if active && count}<span class="filter-count">{count}</span>{/if}
      </span>
    {/if}
    <!-- The count takes its place, for the button to keep its width. -->
    {#if !(compact && active && count)}<i class="codicon codicon-chevron-down chevron motion-turn"></i>{/if}
  </button>

  {#if open}
    <div class="dropdown menu-surface motion-popup" out:leaveCopy class:tall bind:this={menu} style={place}>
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
    gap: 0.4rem;
    height: var(--control-height);
    padding: 0 0.7rem;
    background: var(--fill-soft);
    border: 1px solid var(--fill);
    color: var(--text-secondary);
    border-radius: var(--radius-control);
    white-space: nowrap;
    transition: color var(--motion-hover), background var(--motion-hover);
    max-width: min(15rem, 100%);
  }

  .filter-btn.compact { padding: 0 0.6rem; }

  .filter-btn:hover {
    background: var(--fill);
    color: var(--text-primary);
  }

  .filter-btn.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-text);
  }

  .filter-btn-icon { flex-shrink: 0; }

  .filter-label {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .chevron { font-size: var(--text-sm); opacity: 0.7; flex-shrink: 0; }

  .filter-count {
    flex-shrink: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .dropdown {
    position: absolute;
    top: calc(100% + 0.4rem);
    min-width: 18rem;
    z-index: 100;
  }

  /* As wide as its longest name, which its button would not leave room for. */
  .dropdown.tall {
    min-width: 20rem;
    width: max-content;
    max-width: min(42rem, calc(100vw - 2rem));
    max-height: 32rem;
    overflow-y: auto;
  }

  .dropdown :global(.dd-sep) {
    height: 1px;
    background: var(--border-color);
    margin: 0.4rem 0.6rem;
  }
</style>
