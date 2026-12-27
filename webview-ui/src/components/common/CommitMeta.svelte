<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { displayName, personTooltip } from '../../lib/utils/github-login';

  interface Props {
    author?: string;
    /** Author email: shown on hover, like the graph's author column. */
    authorEmail?: string;
    /** Author date (ISO string); shown per the user's date settings. */
    date?: string;
  }

  let { author, authorEmail = '', date }: Props = $props();
</script>

<!-- "author · date" at the right of a commit row (CommitList, Interactive Rebase). -->
{#if author || date}
  <span class="commit-meta">
    {#if author}<span class="commit-meta-author" use:tooltip={personTooltip(author, authorEmail)}>{displayName(author, authorEmail)}</span>{/if}
    {#if author && date}<span aria-hidden="true">·</span>{/if}
    {#if date}<span class="commit-meta-date" use:tooltip={dateFormatStore.tooltip(date)}>{dateFormatStore.short(date)}</span>{/if}
  </span>
{/if}

<style>
  .commit-meta {
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
    flex-shrink: 1;
    min-width: 0;
    max-width: 40%;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .commit-meta-author {
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  .commit-meta-date {
    flex-shrink: 0;
  }
</style>
