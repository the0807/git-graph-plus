<script lang="ts">
  import type { Snippet } from 'svelte';
  import { dismissOutside } from '../../lib/actions/dismiss-outside';
  import type { Dropdown } from '../../lib/utils/dropdown.svelte';

  // A toolbar button with a menu under it. Items are `.flow-dropdown-item`
  // buttons, `.flow-dropdown-separator` between groups.

  interface Props {
    dropdown: Dropdown;
    kind: 'flow' | 'settings';
    trigger: Snippet;
    children: Snippet;
  }

  let { dropdown, kind, trigger, children }: Props = $props();
</script>

<svelte:window onkeydown={dropdown.onkeydown} />

<div class="{kind}-wrapper" use:dismissOutside={dropdown.open ? dropdown.close : null}>
  {@render trigger()}
  {#if dropdown.open}
    <div class="flow-dropdown" class:settings-dropdown={kind === 'settings'} role={kind === 'settings' ? 'menu' : undefined}>
      {@render children()}
    </div>
  {/if}
</div>

<style>
  .flow-wrapper,
  .settings-wrapper {
    position: relative;
  }

  .flow-dropdown {
    position: absolute;
    top: 100%;
    right: 0;
    margin-top: 4px;
    width: max-content;
    max-width: min(420px, calc(100vw - 16px));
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
    transition: background 0.08s;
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

  .flow-dropdown.settings-dropdown :global(.flow-dropdown-item) {
    gap: 8px;
    padding: 4px 12px 4px 10px;
  }

  .flow-dropdown.settings-dropdown :global(.flow-dropdown-item .codicon) {
    font-size: 14px;
    width: 14px;
    flex-shrink: 0;
  }
</style>
