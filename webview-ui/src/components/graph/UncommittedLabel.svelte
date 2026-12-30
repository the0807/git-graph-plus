<script lang="ts">
  import { cardOnHover } from '../../lib/actions/card-on-hover';
  import { t } from '../../lib/i18n/index.svelte';
  import { worktreeIcon } from '../../lib/ref-badge';
  import { changesHover } from '../../lib/stores/changes-hover.svelte';
  import type { Commit } from '../../lib/types';

  // The text of a row of uncommitted changes. What the number is made of is on
  // its hover card, drawn once for the graph (ChangesHoverCard).

  interface Props {
    hash: string;
    changes: NonNullable<Commit['uncommitted']>;
  }

  let { hash, changes }: Props = $props();

  const { worktree, total, staged, unstaged } = $derived(changes);
  const worktreeName = $derived(worktree?.state ? `${worktree.name} ${t(`graph.worktreeState.${worktree.state}`)}` : worktree?.name ?? '');
</script>

<!-- Anywhere on the row, which has nothing else to tell. -->
<span class="commit-subject" use:cardOnHover={{ card: changesHover, hash, area: '.commit-row' }}>
  <span class="name truncate">{t('graph.uncommitted')}</span>
  {#if worktree}
    <span class="worktree">
      <i class="codicon codicon-{worktreeIcon(worktree)} worktree-icon" role="img" aria-label={t('graph.otherWorktree', { name: worktreeName })}></i>
      <span class="truncate" aria-hidden="true">{worktreeName}</span>
    </span>
  {/if}
  <span class="count-pill" role="img" aria-label={t('graph.uncommittedCount', { total, staged, unstaged })}>{total}</span>
</span>

<style>
  .commit-subject {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    min-width: 0;
  }

  .name {
    min-width: 0;
    font-weight: 600;
    font-style: italic;
    /* The last letter leans out of its box, which cuts it. */
    padding-right: 0.2rem;
  }

  /* Gives way first, and all of it: a fraction of a pixel off the name would
     already end that in an ellipsis. */
  .worktree {
    display: flex;
    flex-shrink: 1000000;
    align-items: center;
    gap: 0.4rem;
    min-width: 1.6rem;
    color: var(--text-secondary);
  }

  .worktree-icon {
    flex-shrink: 0;
    font-size: 1.6rem;
  }

  :global(.commit-row.selected) .worktree { color: inherit; }
</style>
