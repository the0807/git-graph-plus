<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { tooltip } from '../../lib/actions/tooltip';
  import { uiStore } from '../../lib/stores/ui.svelte';

  interface Props extends HTMLButtonAttributes {
    /** Codicon class(es) after "codicon-". */
    icon: string;
    label: string;
    /** The operation it starts: a spinner takes the icon's place meanwhile. */
    operation?: typeof uiStore.operating;
    /** Stays enabled while an operation runs. */
    alwaysEnabled?: boolean;
    /** A number on the button, left out when 0, and its text for screen readers. */
    badge?: { count: number; label: string; kind: 'pull' | 'push' };
    /** Its half of the split button. */
    split?: 'main' | 'chevron';
  }

  let { icon, label, operation, alwaysEnabled = false, badge, split, ...rest }: Props = $props();

  const busy = $derived(!!operation && uiStore.operating === operation);
</script>

<button
  class={['toolbar-btn', split && `split-${split}`, { 'has-badge': badge && badge.count > 0 }]}
  disabled={!alwaysEnabled && uiStore.operating !== null}
  aria-label={badge && badge.count > 0 ? `${label}, ${badge.label}` : label}
  aria-busy={operation ? busy : undefined}
  use:tooltip={label}
  {...rest}
>
  {#if busy}<span class="spinner"></span>{:else}<i class="codicon codicon-{icon}"></i>{/if}
  {#if badge && badge.count > 0}<span class="btn-badge {badge.kind}-badge">{badge.count}</span>{/if}
</button>

<style>
  .toolbar-btn {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 0;
    font-size: 22px;
    border-radius: 5px;
    background: transparent;
    color: var(--text-secondary);
    min-width: 36px;
    height: 36px;
  }

  .toolbar-btn:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .toolbar-btn:disabled {
    opacity: 0.4;
    cursor: wait;
  }

  .btn-badge {
    position: absolute;
    top: -3px;
    right: -3px;
    font-size: 10px;
    font-weight: 700;
    padding: 0 4px;
    border-radius: 8px;
    min-width: 17px;
    text-align: center;
    line-height: 17px;
    box-shadow: 0 0 0 1.5px var(--vscode-editor-background, #1e1e1e);
  }

  /* Grey like the graph's dots for the same commits (.remote-dot): there being
     something to pull is no warning. */
  .pull-badge {
    background: var(--vscode-badge-background, #4d4d4d);
    color: var(--vscode-badge-foreground, #fff);
  }

  .push-badge {
    background: var(--vscode-button-background, #0e639c);
    color: var(--vscode-button-foreground, #fff);
  }

  .unpublished-icon {
    color: var(--vscode-button-background, #0e639c);
    font-size: 18px;
  }

  .split-main {
    min-width: 30px;
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }

  .split-chevron {
    min-width: 22px;
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
  }

  .flow-chevron {
    font-size: 10px;
    margin-left: -2px;
    opacity: 0.7;
  }

  @media (max-width: 420px) {
    .toolbar-btn { min-width: 30px; }
    .split-main { min-width: 26px; }
    .split-chevron { min-width: 18px; }
  }
</style>
