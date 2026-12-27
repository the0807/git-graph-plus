<script lang="ts">
  import type { Snippet } from 'svelte';
  import { tooltip } from '../../lib/actions/tooltip';

  // The search field atop the graph and the reflog: an icon, the input, and
  // what the caller puts after it (result count, prev/next, clear). Those use
  // the shared .search-count, .nav-btn and .close-btn classes styled here.
  interface Props {
    value: string;
    inputEl?: HTMLInputElement;
    placeholder: string;
    /** What a short placeholder leaves out. */
    hint?: string;
    /** The query matched nothing: a warning border. */
    noResults: boolean;
    oninput?: () => void;
    children?: Snippet;
  }

  let { value = $bindable(), inputEl = $bindable(), placeholder, hint, noResults, oninput, children }: Props = $props();
</script>

<div class="search-row" class:no-results={noResults}>
  <i class="codicon codicon-search search-icon"></i>
  <input
    class="search-input"
    type="text"
    bind:this={inputEl}
    bind:value
    {oninput}
    {placeholder}
    use:tooltip={hint}
  />
  {@render children?.()}
</div>

<style>
  .search-row {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 0.4rem;
    /* As the buttons beside it: the theme's input color is a bright band here. */
    background: var(--fill-soft);
    border: 1px solid var(--vscode-contrastBorder, var(--fill));
    border-radius: var(--radius-control);
    padding: 0 0.4rem 0 0.8rem;
    height: var(--control-height);
    transition: border-color var(--motion-hover);
    min-width: 0;
  }

  /* A line of its own: the filters beside it (.search-bar) go below. */
  @container page (max-width: 56rem) {
    .search-row { flex-basis: 100%; }
  }

  .search-row:focus-within {
    border-color: var(--vscode-focusBorder, #007fd4);
  }

  .search-row.no-results {
    border-color: var(--vscode-inputValidation-warningBorder, #b89500);
  }

  .search-icon {
    font-size: 1.4rem;
    color: var(--text-secondary);
    flex-shrink: 0;
    opacity: 0.6;
  }

  .search-row:focus-within .search-icon {
    opacity: 1;
    color: var(--vscode-focusBorder, #007fd4);
  }

  .search-input {
    flex: 1;
    padding: 0 0.2rem;
    background: transparent;
    color: var(--text-primary);
    border: none;
    font-size: inherit;
    font-family: inherit;
    outline: none;
    min-width: 0;
  }

  .search-row :global(.search-count) {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .search-row :global(.search-count.empty) {
    color: var(--status-warning);
  }

  .search-row :global(.nav-btn) {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2.2rem;
    height: 2.2rem;
    padding: 0;
    background: transparent;
    color: var(--text-secondary);
    border-radius: var(--radius-small);
    flex-shrink: 0;
    transition: background var(--motion-hover);
  }

  .search-row :global(.nav-btn:hover:not(:disabled)) {
    background: var(--fill-strong);
    color: var(--text-primary);
  }

  .search-row :global(.nav-btn:disabled) {
    opacity: 0.25;
    cursor: default;
  }

  .search-row :global(.close-btn:hover:not(:disabled)) {
    background: color-mix(in srgb, var(--status-danger) 15%, transparent);
    color: var(--status-danger);
  }
</style>
