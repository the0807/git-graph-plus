<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { bannerSlide } from '../../lib/banner-slide';

  // A state the user has to know of, in a bar across the page: what it is on
  // the left, what to do about it on the right, the main action last.

  interface Props {
    tone: 'warning' | 'success' | 'danger' | 'info' | 'purple';
    icon: string;
    title: string;
    /** One line after the title, cut where there is no room for it. */
    detail?: Snippet;
    /** The whole of `detail`, shown when it is cut. */
    detailText?: string;
    actions?: Snippet;
    /** What goes below the line. */
    children?: Snippet;
    class?: string;
  }

  let { tone, icon, title, detail, detailText = '', actions, children, class: name = '' }: Props = $props();
</script>

<div class="status-bar {name}" style:--bar-color="var(--status-{tone})" transition:bannerSlide>
  <div class="status-bar-line">
    <div class="status-bar-text">
      <i class="codicon codicon-{icon} status-bar-icon"></i>
      <strong class="status-bar-title" role="status">{title}</strong>
      {#if detail}
        <span class="status-bar-detail" use:tooltip={ifCut(detailText)}>{@render detail()}</span>
      {/if}
    </div>
    {#if actions}
      <div class="status-bar-actions">{@render actions()}</div>
    {/if}
  </div>
  {@render children?.()}
</div>

<style>
  .status-bar-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 1.2rem;
    min-height: 3.6rem;
    padding: 0.4rem 1.2rem;
  }

  /* Below this width the actions get a line of their own. */
  .status-bar-text {
    display: flex;
    flex: 1 1 30rem;
    align-items: center;
    gap: 0.8rem;
    min-width: 0;
  }

  .status-bar-icon {
    flex-shrink: 0;
    color: var(--bar-color);
  }

  .status-bar-title {
    flex-shrink: 0;
    color: var(--text-primary);
  }

  .status-bar-detail {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
  }

  .status-bar-actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.6rem;
    margin-left: auto;
  }
</style>
