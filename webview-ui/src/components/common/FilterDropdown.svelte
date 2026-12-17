<script lang="ts">
  // A filter button over a menu, as in the search bar and the reflog. The
  // owner keeps `open` (to close it on Escape or a repo switch) and fills the
  // menu with `.dd-item` buttons, `.dd-sep` lines and checkboxes, styled here.
  import type { Snippet } from 'svelte';
  import { dismissOutside } from '../../lib/actions/dismiss-outside';
  import { tooltip } from '../../lib/actions/tooltip';

  interface Props {
    open: boolean;
    icon: string;
    label: string;
    /** A filter is set: the button is highlighted. */
    active: boolean;
    /** How many values are picked, shown as a badge while active. */
    count?: number;
    tooltip: string;
    /** A long, scrolling list (branches). */
    tall?: boolean;
    children: Snippet;
  }

  let { open = $bindable(), icon, label, active, count, tooltip: tip, tall = false, children }: Props = $props();
</script>

<div class="filter-wrap" use:dismissOutside={open ? () => { open = false; } : null}>
  <button class="filter-btn" class:active onclick={() => { open = !open; }} use:tooltip={tip}>
    <i class="codicon {icon} filter-btn-icon"></i>
    <span class="filter-label">
      {label}
      {#if active && count}<span class="filter-count">{count}</span>{/if}
    </span>
    <i class="codicon {open ? 'codicon-chevron-up' : 'codicon-chevron-down'} chevron"></i>
  </button>

  {#if open}
    <div class="dropdown" class:tall>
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
    transition: color 0.1s, border-color 0.1s;
    max-width: 130px;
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
    overflow: hidden;
    text-overflow: ellipsis;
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
    right: 0;
    background: var(--vscode-menu-background, #252526);
    border: 1px solid var(--vscode-menu-border, #454545);
    border-radius: 6px;
    padding: 4px 0;
    min-width: 160px;
    z-index: 100;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
  }

  :global(body.vscode-light) .dropdown {
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
  }

  .dropdown.tall {
    min-width: 200px;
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

  .dropdown :global(input[type="checkbox"]) {
    appearance: none;
    width: 14px;
    height: 14px;
    border: 1px solid var(--text-secondary);
    border-radius: 3px;
    background: transparent;
    cursor: pointer;
    position: relative;
    flex-shrink: 0;
    pointer-events: none;
  }

  .dropdown :global(input[type="checkbox"]:checked) {
    background: var(--vscode-button-background, #0078d4);
    border-color: var(--vscode-button-background, #0078d4);
  }

  .dropdown :global(input[type="checkbox"]:checked::after) {
    content: '';
    position: absolute;
    left: 4px;
    top: 1px;
    width: 4px;
    height: 8px;
    border: solid #fff;
    border-width: 0 2px 2px 0;
    transform: rotate(45deg);
  }
</style>
