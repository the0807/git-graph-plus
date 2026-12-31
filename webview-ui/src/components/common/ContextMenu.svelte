<script lang="ts" module>
  import { leaveCopy } from '../../lib/leave-copy';
  /** A menu entry that runs an action, or opens `children` as a submenu. */
  export interface MenuAction {
    separator?: undefined;
    label: string;
    /** What it is about, on a second line, cut where it is too long. */
    detail?: string;
    /** The git option it runs with, as the modals show theirs. */
    flag?: string;
    icon?: string;
    /** A CSS color, for an icon that says a state. */
    iconColor?: string;
    action: () => void;
    danger?: boolean;
    disabled?: boolean;
    children?: MenuItem[];
  }
  /** A divider line between groups of entries. */
  export interface MenuSeparator { separator: true }
  export type MenuItem = MenuAction | MenuSeparator;
</script>

<script lang="ts">
  import { surfaceFailure } from '../../lib/utils/surface';
  import { onMount } from 'svelte';
  import { watchOpenMenu } from '../../lib/menu-dismissal';
  import { focusItem, levelItems, MenuNavigation } from '../../lib/utils/menu-navigation.svelte';
  import { clampToViewport } from '../../lib/utils/clamp-to-viewport';

  interface Props {
    x: number;
    y: number;
    items: MenuItem[];
    onClose: () => void;
    /** Size to content instead of the default 280px minimum (short pickers). */
    compact?: boolean;
    /** `x` is where the menu ends: for one below a button at the right. */
    alignRight?: boolean;
  }

  let { x, y, items, onClose, compact = false, alignRight = false }: Props = $props();
  let menuEl: HTMLDivElement | undefined = $state();

  // Whatever had focus when the menu opened (usually the right-clicked row),
  // read before onMount moves focus into the menu; restored on close.
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const nav = new MenuNavigation(() => menuEl, () => onClose());

  onMount(() => {
    // Focus the first item so the menu is usable from the keyboard right away.
    focusItem(levelItems(menuEl)[0]);
    return menuEl && watchOpenMenu(menuEl, opener, () => onClose());
  });

  // Keep menu within viewport using actual rendered size
  // svelte-ignore state_referenced_locally
  let adjustedX = $state(x);
  // svelte-ignore state_referenced_locally
  let adjustedY = $state(y);

  $effect(() => {
    if (menuEl) {
      const size = menuEl.getBoundingClientRect();
      const pos = clampToViewport(alignRight ? Math.max(0, x - size.width) : x, y, size, { width: window.innerWidth, height: window.innerHeight });
      nav.tall = size.height > window.innerHeight;
      adjustedX = pos.x;
      adjustedY = pos.y;
    }
  });
</script>

{#snippet withSubmenu(item: MenuAction, children: MenuItem[], idx: number, level: number)}
  {@const open = nav.isOpen(level, idx)}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="submenu-wrapper" onmouseleave={() => nav.closeSubmenus(level)}>
    <button
      class="menu-item menu-row has-children"
      class:submenu-active={open}
      aria-haspopup="menu"
      aria-expanded={open}
      onmouseenter={(e) => {
        const trigger = e.currentTarget as HTMLElement;
        focusItem(trigger);
        const wrapper = trigger.closest<HTMLElement>('.submenu-wrapper');
        if (wrapper) nav.openSubmenu(level, idx, wrapper, children.length);
      }}
      onclick={(e) => surfaceFailure(nav.enterSubmenu(level, idx, e.currentTarget as HTMLElement, children.length))}
      role="menuitem"
    >
      {#if item.icon}<i class="codicon codicon-{item.icon}"></i>{/if}
      <span class="menu-label">{item.label}</span>
      <i class="codicon codicon-chevron-right submenu-arrow"></i>
    </button>
    {#if open}
      <div class="submenu menu-surface motion-popup {nav.onLeft(level + 1) ? 'on-left motion-to-left' : 'motion-to-right'}" out:leaveCopy use:nav.fit={level + 1} style={nav.style(level + 1)} data-level={level + 1} role="menu" tabindex="-1">
        {#each children as child, childIdx}
          {#if child.separator}
            <div class="menu-line" role="separator"></div>
          {:else if child.children}
            {@render withSubmenu(child, child.children, childIdx, level + 1)}
          {:else}
            <button
              class="menu-item menu-row"
              class:danger={child.danger}
              disabled={child.disabled}
              onmouseenter={(e) => focusItem(e.currentTarget as HTMLElement)}
              onclick={() => { child.action(); onClose(); }}
              role="menuitem"
            >
              {#if child.icon}<i class="codicon codicon-{child.icon}"></i>{/if}
              {child.label}
            </button>
          {/if}
        {/each}
      </div>
    {/if}
  </div>
{/snippet}

<div
  class="context-menu menu-surface motion-popup"
  out:leaveCopy
  class:compact
  class:tall={nav.tall}
  bind:this={menuEl}
  style="left: {adjustedX}px; top: {adjustedY}px;"
  role="menu"
  tabindex="-1"
  onkeydown={nav.onkeydown}
  onscroll={() => nav.closeSubmenus(0)}
>
  {#each items as item, idx}
    {#if item.separator}
      <div class="menu-line" role="separator"></div>
    {:else if item.children}
      {@render withSubmenu(item, item.children, idx, 0)}
    {:else}
      <button
        class="menu-item menu-row"
        class:danger={item.danger}
        class:two-lines={item.detail}
        title={item.detail}
        disabled={item.disabled}
        onmouseenter={(e) => { nav.closeSubmenus(0); focusItem(e.currentTarget as HTMLElement); }}
        onclick={() => { item.action(); onClose(); }}
        role="menuitem"
      >
        {#if item.icon}<i class="codicon codicon-{item.icon}" style:color={item.iconColor}></i>{/if}
        {#if item.detail}
          <!-- Its full text is a title: tooltips are off while a menu is open. -->
          <span class="menu-lines"><span>{item.label}</span> <span class="menu-detail">{item.detail}</span></span>
        {:else}
          <span class="menu-text">{item.label}</span>
        {/if}
        {#if item.flag}<span class="modal-flag-badge menu-flag">{item.flag}</span>{/if}
      </button>
    {/if}
  {/each}
</div>

<style>
  .context-menu {
    outline: none;
    position: fixed;
    z-index: 1000;
    min-width: min(26rem, calc(100vw - 0.8rem));
    /* With two branches in it an item can be wider than the window, where it
       takes a second line. Not narrower for being near the right edge. */
    width: max-content;
    max-width: calc(100vw - 0.8rem);
  }

  .context-menu.tall {
    max-height: 100vh;
    overflow-y: auto;
  }

  .context-menu.compact {
    min-width: 14rem;
  }

  /* Mouse hover also moves focus (so ↑/↓ continue from the pointer), so the
     two, which look alike (.menu-row), never disagree. */
  .menu-item.danger {
    color: var(--status-danger);
  }

  .menu-item.danger:hover:not(:disabled),
  .menu-item.danger:focus-visible:not(:disabled) {
    background: var(--vscode-inputValidation-errorBackground, #5a1d1d);
    /* The error background is dark red on dark themes and pale on light
       ones: the theme foreground reads on both, a fixed white didn't. */
    color: var(--vscode-foreground);
  }

  /* The icon belongs to the label. */
  .two-lines { align-items: flex-start; }

  .menu-lines {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .menu-text {
    min-width: 0;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .menu-detail {
    max-width: 22rem;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 0.9em;
    opacity: 0.75;
  }

  /* At the end of the row, in the row's own color, also when it is picked. */
  .menu-flag {
    margin-left: auto;
    color: inherit;
  }

  /* Not touching the label where the menu is only as wide as its text. */
  .menu-item:has(.menu-flag) { gap: 1.2rem; }

  .menu-label {
    flex: 1;
  }

  .submenu-active {
    background: var(--vscode-menu-selectionBackground, var(--bg-selected));
    color: var(--vscode-menu-selectionForeground, var(--text-selected));
  }

  .submenu-wrapper {
    position: relative;
  }

  .submenu {
    position: absolute;
    left: 100%;
    /* The menu's padding and border, then a little gap. */
    margin-left: 0.7rem;
    min-width: 18rem;
    width: max-content;
    max-width: min(40rem, calc(100vw - 0.8rem));
    z-index: 1001;
  }

  /* A name of any length wraps: what it ends with is to be read too. */
  .submenu .menu-label {
    min-width: 0;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .submenu.on-left {
    left: auto;
    right: 100%;
    margin-left: 0;
    margin-right: 0.7rem;
  }

  /* Transparent bridge spanning the gap between the trigger and the flyout
     (its margin plus the menu's border). Without it, the cursor crossing
     the gap leaves .submenu-wrapper, whose mouseleave closes the submenu
     before the pointer reaches it (issue #132). Same fix as the Git Flow
     flyout in FlowMenu.svelte. */
  .submenu::before {
    content: '';
    position: absolute;
    top: 0;
    right: 100%;
    width: 1.2rem;
    height: 100%;
  }

  .submenu.on-left::before {
    right: auto;
    left: 100%;
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .menu-item.danger:hover:not(:disabled),
  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .menu-item.danger:focus-visible:not(:disabled) {
    background: rgba(183, 28, 28, 0.08);
    color: var(--status-danger);
  }
</style>
