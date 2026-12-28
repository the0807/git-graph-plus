<script lang="ts">
  import type { AuthorStat } from '../../../../src/git/git-stats';
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { avatarStore } from '../../lib/stores/avatars.svelte';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import { statsStore } from '../../lib/stores/stats.svelte';
  import { displayName, personTooltip } from '../../lib/utils/github-login';
  import { formatShare } from '../../lib/utils/share';
  import LoadMoreButton from './LoadMoreButton.svelte';
  import StatsSection from './StatsSection.svelte';

  interface Props {
    byAuthor: AuthorStat[];
    totalCommits: number;
    /** Kept by the owner, so a reload doesn't fold the list again. */
    showAll: boolean;
  }

  let { byAuthor, totalCommits, showAll = $bindable() }: Props = $props();

  const growing = !statsStore.barsShown;
  statsStore.barsShown = true;

  // Avatars for the top contributors only: a large repo has thousands of
  // authors, and asking for every one would flood Gravatar and push the
  // graph's avatars out of the host's cache.
  const AVATAR_AUTHORS = 50;
  // Rows shown until "Show all": a repo can have tens of thousands of authors.
  const AUTHOR_LIMIT = 500;

  const fmtCount = (n: number) => n.toLocaleString(i18n.locale);
  const maxCount = $derived(byAuthor[0]?.count || 1);
</script>

<StatsSection title={t('stats.contributors', { count: byAuthor.length })} subtitle={t('stats.totalCommits', { count: fmtCount(totalCommits) })}>
  <div class="author-list">
    {#each showAll ? byAuthor : byAuthor.slice(0, AUTHOR_LIMIT) as author, i}
      <div class="author-row">
        <span class="author-rank">#{i + 1}</span>
        {#if avatarStore.enabled}
          {#if i < AVATAR_AUTHORS}
            <img class="author-avatar" src={avatarStore.url(author.email)} alt="" use:fadeOnChange={avatarStore.has(author.email)} />
          {:else}
            <span class="author-avatar"></span>
          {/if}
        {/if}
        <div class="author-info">
          <span class="author-name truncate" use:tooltip={ifCut(personTooltip(author.author, author.email))}>{displayName(author.author, author.email)}</span>
          <div class="author-bar-container">
            <div class="author-bar" class:motion-bar={growing} style="width: {(author.count / maxCount) * 100}%"></div>
          </div>
        </div>
        <span class="author-count">{fmtCount(author.count)}</span>
        <span class="author-percent">{formatShare(author.count, totalCommits)}</span>
      </div>
    {/each}
  </div>
  {#if !showAll && byAuthor.length > AUTHOR_LIMIT}
    <LoadMoreButton label={t('stats.showAllContributors', { count: fmtCount(byAuthor.length) })} loading={false} onclick={() => { showAll = true; }} />
  {/if}
</StatsSection>

<style>
  /* ---- Contributors ---- */
  .author-list {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .author-row {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    font-size: inherit;
    padding: 0.4rem 0.6rem;
    border-radius: var(--radius-control);
    transition: background var(--motion-hover);
  }

  .author-row:hover {
    background: var(--bg-hover);
  }

  .author-rank {
    min-width: 2.4rem;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-align: right;
    flex-shrink: 0;
  }

  .author-avatar {
    width: 2.6rem;
    height: 2.6rem;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .author-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }

  .author-name {
    font-size: inherit;
    color: var(--text-primary);
  }

  .author-bar-container {
    height: 0.6rem;
    background: var(--fill);
    border-radius: var(--radius-pill);
    overflow: hidden;
  }

  .author-bar {
    height: 100%;
    background: var(--vscode-charts-blue, #63b0f4);
    border-radius: var(--radius-pill);
  }

  .author-count {
    min-width: 4rem;
    text-align: right;
    color: var(--text-primary);
    font-size: var(--text-sm);
    flex-shrink: 0;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .author-percent {
    width: 3.8rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    flex-shrink: 0;
  }
</style>
