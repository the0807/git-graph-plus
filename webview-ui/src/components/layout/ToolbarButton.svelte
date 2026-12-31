<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { tooltip } from '../../lib/actions/tooltip';
  import { arrivalFade } from '../../lib/arrival-fade';
  import { uiStore } from '../../lib/stores/ui.svelte';

  interface Props extends HTMLButtonAttributes {
    /** Codicon class(es) after "codicon-". */
    icon: string;
    label: string;
    /** The operation it starts: a spinner takes the icon's place meanwhile. */
    operation?: typeof uiStore.operating;
    /** Stays enabled while an operation runs. */
    alwaysEnabled?: boolean;
    /** It opens a menu, which its icon doesn't say. */
    arrow?: boolean;
    /** A number on the button, left out when 0, and its text for the tooltip and screen readers. */
    badge?: { count: number; label: string; kind: 'pull' | 'push' };
  }

  let { icon, label, operation, alwaysEnabled = false, arrow = false, badge, ...rest }: Props = $props();

  const text = $derived(badge && badge.count > 0 ? `${label}, ${badge.label}` : label);
  const busy = $derived(!!operation && uiStore.operating === operation);
</script>

<button
  class={['toolbar-btn', { 'has-badge': badge && badge.count > 0, 'has-arrow': arrow }]}
  disabled={!alwaysEnabled && uiStore.operating !== null}
  aria-label={text}
  aria-busy={operation ? busy : undefined}
  use:tooltip={text}
  {...rest}
>
  {#if busy}<span class="spinner"></span>{:else}<i class="codicon codicon-{icon}"></i>{/if}
  {#if arrow}<i class="codicon codicon-chevron-down menu-arrow motion-turn"></i>{/if}
  {#if badge && badge.count > 0}<span class="btn-badge {badge.kind}-badge" transition:arrivalFade>{badge.count}</span>{/if}
</button>

<style>
  .toolbar-btn {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 3.2rem;
    height: 3.2rem;
    padding: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
  }

  .toolbar-btn:hover:not(:disabled) {
    background: var(--fill);
    color: var(--text-primary);
  }

  .toolbar-btn .codicon { font-size: 1.8rem; }

  .has-arrow { gap: 0.2rem; padding: 0 0.5rem; }
  .toolbar-btn .menu-arrow { font-size: var(--text-sm); opacity: 0.7; }

  .toolbar-btn:disabled {
    opacity: 0.4;
    cursor: wait;
  }

  .btn-badge {
    position: absolute;
    top: -0.2rem;
    right: -0.3rem;
    min-width: 1.6rem;
    padding: 0 0.4rem;
    border-radius: var(--radius-pill);
    font-size: 1rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.6rem;
    text-align: center;
    /* Cut out of the icon below it. */
    box-shadow: 0 0 0 2px var(--bg-secondary);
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
    color: var(--accent-text);
  }

  @container page (max-width: 42rem) {
    .toolbar-btn { min-width: 3rem; }
    .has-arrow { padding: 0 0.2rem; }
  }
</style>
