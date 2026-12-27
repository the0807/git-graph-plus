<script lang="ts">
  import type { Snippet } from 'svelte';
  import { dismissOutside } from '../../lib/actions/dismiss-outside';
  import { leaveCopy } from '../../lib/leave-copy';
  import { menuItemForKey } from '../../lib/menu-keys';
  import type { Dropdown } from '../../lib/utils/dropdown.svelte';

  // A toolbar button with a menu under it. Items are `.flow-dropdown-item`
  // buttons, `.flow-dropdown-separator` between groups.

  interface Props {
    dropdown: Dropdown;
    kind: 'flow' | 'more';
    trigger: Snippet;
    children: Snippet;
  }

  let { dropdown, kind, trigger, children }: Props = $props();

  // Menu keys, also from the button that opened it: ↑/↓, Home/End, → into a
  // flyout and ← back. Stopped here so the graph's own arrows don't also fire.
  function handleKeydown(e: KeyboardEvent & { currentTarget: HTMLElement }) {
    if (!dropdown.open) return;
    const active = document.activeElement as HTMLElement | null;
    const flyout = active?.closest('.flow-submenu') ?? null;
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('button.flow-dropdown-item:not(:disabled)')]
      .filter(item => item.closest('.flow-submenu') === flyout);
    const wrapper = active?.closest('.flow-submenu-wrapper');
    const next = e.key === 'ArrowRight' && !flyout ? wrapper?.querySelector<HTMLElement>('.flow-submenu button')
      : e.key === 'ArrowLeft' && flyout ? wrapper?.querySelector<HTMLElement>('.flow-submenu-trigger')
      : menuItemForKey(e.key, items, active);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    next.focus();
  }
</script>

<svelte:window onkeydown={dropdown.onkeydown} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="{kind}-wrapper" onkeydown={handleKeydown} use:dismissOutside={dropdown.open ? dropdown.close : null}>
  {@render trigger()}
  {#if dropdown.open}
    <div class="flow-dropdown motion-popup" out:leaveCopy class:more-dropdown={kind === 'more'} role={kind === 'more' ? 'menu' : undefined}>
      {@render children()}
    </div>
  {/if}
</div>

<style>
  .flow-wrapper,
  .more-wrapper {
    position: relative;
  }

  .flow-dropdown {
    position: absolute;
    top: 100%;
    right: 0;
    margin-top: 4px;
    width: max-content;
    max-width: min(420px, calc(100vw - 28px));
    background: var(--vscode-menu-background, var(--bg-secondary));
    border: 1px solid var(--vscode-menu-border, var(--border-color));
    border-radius: 4px;
    padding: 4px 0;
    z-index: 100;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    font-size: var(--vscode-font-size, 13px);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .flow-dropdown {
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
  }

  .flow-dropdown :global(.flow-dropdown-item) {
    display: flex;
    align-items: center;
    width: 100%;
    padding: 3px 14px;
    font-size: inherit;
    text-align: left;
    background: none;
    border: none;
    color: var(--vscode-menu-foreground, var(--text-primary));
    cursor: pointer;
    white-space: nowrap;
    transition: background var(--motion-hover);
  }

  .flow-dropdown :global(.flow-dropdown-item:hover:not(.disabled)) {
    background: var(--vscode-menu-selectionBackground, var(--bg-selected));
    color: var(--vscode-menu-selectionForeground, var(--text-selected));
  }

  .flow-dropdown :global(.flow-dropdown-item.disabled) {
    opacity: 0.5;
    cursor: default;
  }

  .flow-dropdown :global(.flow-dropdown-separator) {
    height: 1px;
    margin: 4px 8px;
    background: var(--border-color);
  }

  .flow-dropdown.more-dropdown :global(.flow-dropdown-item) {
    gap: 8px;
    padding: 4px 12px 4px 10px;
  }

  .flow-dropdown.more-dropdown :global(.flow-dropdown-item .codicon) {
    font-size: 14px;
    width: 14px;
    flex-shrink: 0;
  }

  /* From the button, a wide menu would begin off screen: it ends where the
     toolbar does instead (.toolbar-right). */
  @media (max-width: 520px) {
    .flow-wrapper, .more-wrapper { position: static; }
  }
</style>
