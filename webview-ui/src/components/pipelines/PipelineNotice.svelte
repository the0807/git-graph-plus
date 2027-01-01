<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t } from '../../lib/i18n/index.svelte';

  // In place of a run's jobs or a job's log: why there are none, or what to
  // wait for.

  interface Props {
    /** What couldn't be read, and how to ask for it again. */
    problem?: { text: string; retry: (() => void) | null; asking: boolean };
    children?: Snippet;
  }

  let { problem, children }: Props = $props();
</script>

<div class="wait" role={problem ? 'status' : undefined}>
  {#if problem}
    <i class="codicon codicon-warning"></i>
    <div>{problem.text}</div>
    {#if problem.retry}
      <button disabled={problem.asking} aria-busy={problem.asking} onclick={problem.retry}>
        {#if problem.asking}<span class="spinner"></span>{:else}<i class="codicon codicon-refresh"></i>{/if} {t('pipelines.checkAgain')}
      </button>
    {/if}
  {/if}
  {@render children?.()}
</div>

<style>
  .wait {
    flex: 1;
    align-self: center;
    max-width: 42rem;
    margin: 0 auto;
    padding: 2rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    text-align: center;
  }

  .wait :global(button) {
    flex-shrink: 0;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
  }
</style>
