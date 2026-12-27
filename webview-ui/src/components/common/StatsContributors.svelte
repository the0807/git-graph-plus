<script lang="ts">
  import type { AuthorStat } from '../../../../src/git/git-stats';
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { avatarStore } from '../../lib/stores/avatars.svelte';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import { statsStore } from '../../lib/stores/stats.svelte';
  import { displayName } from '../../lib/utils/github-login';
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
          <span class="author-name truncate">{displayName(author.author, author.email)}</span>
          <div class="author-bar-container">
            <div class="author-bar motion-moves" class:motion-bar={growing} style="width: {(author.count / maxCount) * 100}%"></div>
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
    gap: 2px;
  }

  .author-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: inherit;
    padding: 4px 6px;
    border-radius: 4px;
  }

  .author-row:hover {
    background: var(--bg-hover);
  }

  .author-rank {
    width: 24px;
    color: var(--text-secondary);
    font-size: 10px;
    text-align: right;
    flex-shrink: 0;
    opacity: 0.6;
  }

  .author-avatar {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .author-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .author-name {
    font-size: inherit;
    color: var(--text-primary);
  }

  .author-bar-container {
    height: 4px;
    background: rgba(128, 128, 128, 0.1);
    border-radius: 2px;
    overflow: hidden;
  }

  .author-bar {
    height: 100%;
    background: var(--vscode-charts-blue, #63b0f4);
    border-radius: 2px;
    transition: width var(--motion-bar);
  }

  .author-count {
    width: 40px;
    text-align: right;
    color: var(--text-primary);
    font-size: 11px;
    flex-shrink: 0;
    font-weight: 600;
    font-family: var(--vscode-editor-font-family, monospace);
  }

  .author-percent {
    width: 32px;
    text-align: right;
    color: var(--text-secondary);
    font-size: 10px;
    flex-shrink: 0;
  }
</style>
