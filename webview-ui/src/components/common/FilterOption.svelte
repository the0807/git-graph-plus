<script lang="ts">
  // A pickable entry of a FilterDropdown: a toggle button with a check box
  // drawn in. A real <input type="checkbox"> inside a <button> is invalid
  // HTML, and the button already carries the state (aria-pressed).
  import type { Snippet } from 'svelte';
  import { tooltip } from '../../lib/actions/tooltip';

  interface Props {
    checked: boolean;
    onclick: () => void;
    tooltip?: string;
    children: Snippet;
  }

  let { checked, onclick, tooltip: tip, children }: Props = $props();
</script>

<button class="dd-item" class:active={checked} aria-pressed={checked} {onclick} use:tooltip={tip}>
  <span class="dd-check" class:checked aria-hidden="true"></span>
  {@render children()}
</button>

<style>
  .dd-check {
    width: 14px;
    height: 14px;
    border: 1px solid var(--text-secondary);
    border-radius: 3px;
    background: transparent;
    position: relative;
    flex-shrink: 0;
    box-sizing: border-box;
  }

  .dd-check.checked {
    background: var(--vscode-button-background, #0078d4);
    border-color: var(--vscode-button-background, #0078d4);
  }

  .dd-check.checked::after {
    content: '';
    position: absolute;
    left: 4px;
    top: 1px;
    width: 4px;
    height: 8px;
    border: solid var(--vscode-button-foreground, #fff);
    border-width: 0 2px 2px 0;
    transform: rotate(45deg);
  }
</style>
