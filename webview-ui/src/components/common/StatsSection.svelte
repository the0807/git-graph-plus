<script lang="ts">
  import type { Snippet } from 'svelte';
  import { tooltip } from '../../lib/actions/tooltip';

  interface Props {
    title: string;
    subtitle: string;
    subtitleTooltip?: string;
    children: Snippet;
  }

  let { title, subtitle, subtitleTooltip = '', children }: Props = $props();
</script>

<div class="stats-section">
  <div class="section-header">
    <h3 class="stats-title">{title}</h3>
    <span class="stats-subtitle" use:tooltip={subtitleTooltip}>{subtitle}</span>
  </div>
  {@render children()}
</div>

<style>
  .stats-section {
    min-width: 0;
  }

  .section-header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 8px;
    margin-bottom: 12px;
  }

  .stats-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  /* Kept whole: in a narrow panel it drops below the title instead of
     wrapping beside it. */
  .stats-subtitle {
    white-space: nowrap;
    font-size: 11px;
    color: var(--text-secondary);
  }
</style>
