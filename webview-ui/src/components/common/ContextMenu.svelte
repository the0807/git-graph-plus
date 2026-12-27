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
      adjustedX = pos.x;
      adjustedY = pos.y;
    }
  });
</script>

<div
  class="context-menu motion-popup"
  out:leaveCopy
  class:compact
  bind:this={menuEl}
  style="left: {adjustedX}px; top: {adjustedY}px;"
  role="menu"
  tabindex="-1"
  onkeydown={nav.onkeydown}
>
  {#each items as item, idx}
    {#if item.separator}
      <div class="separator" role="separator"></div>
    {:else if item.children}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="submenu-wrapper" onmouseleave={() => { nav.activeSubmenu = null; }}>
        <button
          class="menu-item has-children"
          class:submenu-active={nav.activeSubmenu === idx}
          aria-haspopup="menu"
          aria-expanded={nav.activeSubmenu === idx}
          onmouseenter={(e) => {
            const trigger = e.currentTarget as HTMLElement;
            focusItem(trigger);
            const wrapper = trigger.closest<HTMLElement>('.submenu-wrapper');
            if (wrapper) nav.openSubmenu(idx, wrapper, item.children?.length ?? 0);
          }}
          onclick={(e) => surfaceFailure(nav.enterSubmenu(idx, e.currentTarget as HTMLElement, item.children?.length ?? 0))}
          role="menuitem"
        >
          {#if item.icon}<i class="codicon codicon-{item.icon} menu-icon"></i>{/if}
          <span class="menu-label">{item.label}</span>
          <i class="codicon codicon-chevron-right submenu-arrow"></i>
        </button>
        {#if nav.activeSubmenu === idx}
          <div class="submenu motion-popup {nav.submenuOnLeft ? 'on-left motion-to-left' : 'motion-to-right'}" out:leaveCopy style="top: calc(-5px + {nav.submenuOffsetY}px);" role="menu" tabindex="-1">
            {#each item.children as child}
              {#if child.separator}
                <div class="separator" role="separator"></div>
              {:else}
                <button
                  class="menu-item"
                  class:danger={child.danger}
                  disabled={child.disabled}
                  onmouseenter={(e) => focusItem(e.currentTarget as HTMLElement)}
                  onclick={() => { child.action(); onClose(); }}
                  role="menuitem"
                >
                  {#if child.icon}<i class="codicon codicon-{child.icon} menu-icon"></i>{/if}
                  {child.label}
                </button>
              {/if}
            {/each}
          </div>
        {/if}
      </div>
    {:else}
      <button
        class="menu-item"
        class:danger={item.danger}
        class:two-lines={item.detail}
        title={item.detail}
        disabled={item.disabled}
        onmouseenter={(e) => { nav.activeSubmenu = null; focusItem(e.currentTarget as HTMLElement); }}
        onclick={() => { item.action(); onClose(); }}
        role="menuitem"
      >
        {#if item.icon}<i class="codicon codicon-{item.icon} menu-icon"></i>{/if}
        {#if item.detail}
          <!-- Its full text is a title: tooltips are off while a menu is open. -->
          <span class="menu-lines"><span>{item.label}</span> <span class="menu-detail">{item.detail}</span></span>
        {:else}
          {item.label}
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
    background: var(--vscode-menu-background, var(--bg-secondary));
    border: 1px solid var(--vscode-menu-border, var(--border-color));
    border-radius: 4px;
    padding: 4px 0;
    min-width: 280px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    font-size: var(--vscode-font-size, 13px);
  }

  .context-menu.compact {
    min-width: 140px;
  }

  .menu-item {
    display: flex;
    align-items: center;
    width: 100%;
    padding: 3px 14px;
    white-space: nowrap;
    text-align: left;
    font-size: inherit;
    background: transparent;
    color: var(--vscode-menu-foreground, var(--text-primary));
    border: none;
    cursor: pointer;
    transition: background var(--motion-hover);
  }

  /* Keyboard focus looks like hover; mouse hover also moves focus (so ↑/↓
     continue from the pointer), so the two never disagree. */
  .menu-item:focus { outline: none; }

  .menu-item:hover:not(:disabled),
  .menu-item:focus-visible:not(:disabled) {
    background: var(--vscode-menu-selectionBackground, var(--bg-selected));
    color: var(--vscode-menu-selectionForeground, var(--text-selected));
  }

  .menu-item:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .menu-item.danger {
    color: var(--vscode-errorForeground, #f44336);
  }

  .menu-item.danger:hover:not(:disabled),
  .menu-item.danger:focus-visible:not(:disabled) {
    background: var(--vscode-inputValidation-errorBackground, #5a1d1d);
    /* The error background is dark red on dark themes and pale on light
       ones: the theme foreground reads on both, a fixed white didn't. */
    color: var(--vscode-foreground);
  }

  .menu-icon {
    font-size: 14px;
    margin-right: 6px;
    opacity: 0.7;
    flex-shrink: 0;
  }

  /* The icon belongs to the label. */
  .two-lines { align-items: flex-start; }

  .menu-lines {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .menu-detail {
    max-width: 220px;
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
  .menu-item:has(.menu-flag) { gap: 12px; }

  .menu-label {
    flex: 1;
  }

  .has-children {
    justify-content: space-between;
  }

  .submenu-arrow {
    margin-left: auto;
    font-size: 11px;
    opacity: 0.5;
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
    top: -5px;
    margin-left: 2px;
    background: var(--vscode-menu-background, var(--bg-secondary));
    border: 1px solid var(--vscode-menu-border, var(--border-color));
    border-radius: 4px;
    padding: 4px 0;
    min-width: 180px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    z-index: 1001;
  }

  .submenu.on-left {
    left: auto;
    right: 100%;
    margin-left: 0;
    margin-right: 2px;
  }

  /* Transparent bridge spanning the gap between the trigger and the flyout
     (the 2px margin plus the menu's border). Without it, the cursor crossing
     the gap leaves .submenu-wrapper, whose mouseleave closes the submenu
     before the pointer reaches it (issue #132). Same fix as the Git Flow
     flyout in FlowMenu.svelte. */
  .submenu::before {
    content: '';
    position: absolute;
    top: 0;
    right: 100%;
    width: 8px;
    height: 100%;
  }

  .submenu.on-left::before {
    right: auto;
    left: 100%;
  }

  .separator {
    height: 1px;
    margin: 4px 8px;
    background: var(--border-color);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .context-menu {
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .submenu {
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .menu-item.danger:hover:not(:disabled),
  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .menu-item.danger:focus-visible:not(:disabled) {
    background: rgba(183, 28, 28, 0.08);
    color: var(--status-danger);
  }
</style>
