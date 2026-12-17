<script lang="ts">
  // The "load more" row at the end of a long list (the graph, the reflog).
  interface Props {
    label: string;
    loading: boolean;
    onclick: () => void;
  }

  let { label, loading, onclick }: Props = $props();
</script>

<div class="load-more-row">
  <button class="load-more-btn" disabled={loading} {onclick}>
    {#if loading}
      <span class="spinner"></span>
    {:else}
      <i class="codicon codicon-chevron-down"></i>
    {/if}
    {label}
  </button>
</div>

<style>
  .load-more-row {
    display: flex;
    justify-content: center;
    padding: 10px 0 12px;
  }

  .load-more-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 16px;
    font-size: inherit;
    background: transparent;
    color: var(--text-secondary);
    border: 1px solid var(--border-color);
    border-radius: 4px;
    cursor: pointer;
  }

  .load-more-btn:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--bg-hover);
    border-color: var(--text-secondary);
  }

  .load-more-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
