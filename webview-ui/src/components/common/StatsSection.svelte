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
    padding: 1.4rem 1.6rem 1.6rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
  }

  .section-header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 0.8rem;
    margin-bottom: 1.2rem;
  }

  .stats-title {
    font-size: var(--text-base);
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  /* Kept whole: in a narrow panel it drops below the title instead of
     wrapping beside it. */
  .stats-subtitle {
    white-space: nowrap;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
</style>
