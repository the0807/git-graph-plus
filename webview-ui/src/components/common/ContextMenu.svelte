<script lang="ts" module>
  /** A menu entry that runs an action, or opens `children` as a submenu. */
  export interface MenuAction {
    separator?: undefined;
    label: string;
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
  import { onMount, tick } from 'svelte';
  import { suppressTooltips } from '../../lib/actions/tooltip';
  import { clampToViewport } from '../../lib/utils/clamp-to-viewport';

  interface Props {
    x: number;
    y: number;
    items: MenuItem[];
    onClose: () => void;
    /** Size to content instead of the default 280px minimum (short pickers). */
    compact?: boolean;
  }

  let { x, y, items, onClose, compact = false }: Props = $props();
  let menuEl: HTMLDivElement | undefined = $state();
  let activeSubmenu = $state<number | null>(null);
  let submenuOnLeft = $state(false);
  let submenuOffsetY = $state(0);

  // Whatever had focus when the menu opened (usually the right-clicked row),
  // read before onMount moves focus into the menu; restored on close.
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  /** Enabled items of one menu level (top level or the open submenu). */
  function levelItems(scope: Element | null | undefined): HTMLElement[] {
    if (!scope) return [];
    return [...scope.querySelectorAll<HTMLElement>(
      ':scope > .menu-item:not(:disabled), :scope > .submenu-wrapper > .menu-item:not(:disabled)',
    )];
  }

  function focusItem(el: HTMLElement | undefined) { el?.focus({ preventScroll: true }); }

  function openSubmenu(idx: number, wrapper: HTMLElement, childCount: number) {
    activeSubmenu = idx;
    const rect = wrapper.getBoundingClientRect();
    submenuOnLeft = rect.right + 190 > window.innerWidth;
    const submenuHeight = childCount * 30 + 8;
    const overflow = rect.top + submenuHeight - window.innerHeight + 4;
    submenuOffsetY = overflow > 0 ? -overflow : 0;
  }

  function submenuEl(): HTMLElement | null { return menuEl?.querySelector<HTMLElement>('.submenu') ?? null; }

  function parentItem(): HTMLElement | undefined {
    return menuEl?.querySelector<HTMLElement>('.submenu-wrapper > .menu-item.submenu-active') ?? undefined;
  }

  async function enterSubmenu(idx: number, trigger: HTMLElement, childCount: number) {
    const wrapper = trigger.closest<HTMLElement>('.submenu-wrapper');
    if (!wrapper) return;
    openSubmenu(idx, wrapper, childCount);
    await tick();
    focusItem(levelItems(submenuEl())[0]);
  }

  function leaveSubmenu() {
    const parent = parentItem();
    activeSubmenu = null;
    focusItem(parent);
  }

  // Native-menu keys: ↑/↓ (wrapping), Home/End, → / Enter into a submenu,
  // ← / Esc back out, Esc at the top closes. Handled on the menu element and
  // stopped there so window-level shortcuts (graph ↑/↓ navigation, Esc closing
  // the details panel) don't also fire.
  function handleMenuKeydown(e: KeyboardEvent) {
    const inSub = activeSubmenu !== null && !!submenuEl()?.contains(document.activeElement);
    const items = levelItems(inSub ? submenuEl() : menuEl);
    const i = items.indexOf(document.activeElement as HTMLElement);
    const active = document.activeElement as HTMLElement | null;
    let handled = true;
    switch (e.key) {
      case 'ArrowDown': focusItem(items[(i + 1) % items.length]); break;
      case 'ArrowUp': focusItem(items[(i - 1 + items.length) % items.length]); break;
      case 'Home': focusItem(items[0]); break;
      case 'End': focusItem(items[items.length - 1]); break;
      case 'ArrowRight':
        if (!inSub && active?.classList.contains('has-children')) active.click();
        break;
      case 'ArrowLeft':
        if (inSub) leaveSubmenu();
        break;
      case 'Escape':
        if (inSub) leaveSubmenu(); else onClose();
        break;
      case 'Tab': break; // stay inside the menu, like native menus
      default: handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  onMount(() => {
    // Focus the first item so the menu is usable from the keyboard right away.
    focusItem(levelItems(menuEl)[0]);
    // Hover tooltips out-rank the menu on z-index; keep them hidden while it's
    // open so a stray mousemove can't pop one over the menu (issue #19).
    const releaseTooltips = suppressTooltips();
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (menuEl && !menuEl.contains(target)) {
        onClose();
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') { onClose(); }
    }
    // The menu is fixed at the click point, so once the content under it moves
    // it points at the wrong row: close on any scroll/wheel outside the menu
    // (scroll doesn't bubble, hence capture) and on resize, like native menus.
    function handleScrollOutside(e: Event) {
      const target = e.target as Node | null;
      if (!menuEl || !target || !menuEl.contains(target)) onClose();
    }
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape);
    window.addEventListener('scroll', handleScrollOutside, true);
    window.addEventListener('wheel', handleScrollOutside, { capture: true, passive: true });
    window.addEventListener('resize', onClose);
    // A click outside the webview (VS Code's editor, sidebar, ...) never
    // arrives as a mousedown here; the window losing focus closes the menu,
    // like VS Code's own menus.
    let windowBlurred = false;
    function handleBlur() {
      windowBlurred = true;
      onClose();
    }
    window.addEventListener('blur', handleBlur);
    return () => {
      // Back to the row/button the menu was opened from, unless focus has
      // already moved on (e.g. the chosen action opened a modal). A blurred
      // frame keeps its activeElement, so that check alone can't tell that
      // focus left the webview: never pull it back after a window blur.
      const active = document.activeElement;
      const focusStillHere = !active || active === document.body || !!menuEl?.contains(active);
      if (!windowBlurred && focusStillHere && opener?.isConnected) opener.focus({ preventScroll: true });
      releaseTooltips();
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape);
      window.removeEventListener('scroll', handleScrollOutside, true);
      window.removeEventListener('wheel', handleScrollOutside, { capture: true });
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', handleBlur);
    };
  });

  // Keep menu within viewport using actual rendered size
  // svelte-ignore state_referenced_locally
  let adjustedX = $state(x);
  // svelte-ignore state_referenced_locally
  let adjustedY = $state(y);

  $effect(() => {
    if (menuEl) {
      const pos = clampToViewport(x, y, menuEl.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight });
      adjustedX = pos.x;
      adjustedY = pos.y;
    }
  });
</script>

<div
  class="context-menu"
  class:compact
  bind:this={menuEl}
  style="left: {adjustedX}px; top: {adjustedY}px;"
  role="menu"
  tabindex="-1"
  onkeydown={handleMenuKeydown}
>
  {#each items as item, idx}
    {#if item.separator}
      <div class="separator" role="separator"></div>
    {:else if item.children}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="submenu-wrapper" onmouseleave={() => { activeSubmenu = null; }}>
        <button
          class="menu-item has-children"
          class:submenu-active={activeSubmenu === idx}
          aria-haspopup="menu"
          aria-expanded={activeSubmenu === idx}
          onmouseenter={(e) => {
            const trigger = e.currentTarget as HTMLElement;
            focusItem(trigger);
            const wrapper = trigger.closest<HTMLElement>('.submenu-wrapper');
            if (wrapper) openSubmenu(idx, wrapper, item.children?.length ?? 0);
          }}
          onclick={(e) => surfaceFailure(enterSubmenu(idx, e.currentTarget as HTMLElement, item.children?.length ?? 0))}
          role="menuitem"
        >
          {#if item.icon}<i class="codicon codicon-{item.icon} menu-icon"></i>{/if}
          <span class="menu-label">{item.label}</span>
          <i class="codicon codicon-chevron-right submenu-arrow"></i>
        </button>
        {#if activeSubmenu === idx}
          <div class="submenu" class:on-left={submenuOnLeft} style="top: calc(-5px + {submenuOffsetY}px);" role="menu" tabindex="-1">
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
        disabled={item.disabled}
        onmouseenter={(e) => { activeSubmenu = null; focusItem(e.currentTarget as HTMLElement); }}
        onclick={() => { item.action(); onClose(); }}
        role="menuitem"
      >
        {#if item.icon}<i class="codicon codicon-{item.icon} menu-icon"></i>{/if}
        {item.label}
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
    transition: background 0.08s;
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
     flyout in Toolbar.svelte. */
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
