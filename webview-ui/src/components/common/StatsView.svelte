<script lang="ts">
  import { onMount } from 'svelte';
  import { STATS_PERIODS, type StatsPeriod } from '../../../../src/git/git-stats';
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { slideMark } from '../../lib/actions/slide-mark';
  import { t } from '../../lib/i18n/index.svelte';
  import { statsStore } from '../../lib/stores/stats.svelte';
  import { StatsLoader } from '../../lib/utils/stats-loader.svelte';
  import StatsContributors from './StatsContributors.svelte';
  import StatsHeatmap from './StatsHeatmap.svelte';

  const loader = new StatsLoader();
  onMount(() => loader.start());

  let showAllAuthors = $state(false);
  const byAuthor = $derived(statsStore.current?.byAuthor ?? []);
  const byWeekdayHour = $derived(statsStore.current?.byWeekdayHour ?? []);
  const totalCommits = $derived(byAuthor.reduce((sum, a) => sum + a.count, 0));

  const PERIOD_LABELS = {
    month: 'stats.periodMonth',
    year: 'stats.periodYear',
    all: 'stats.periodAll',
  } as const satisfies Record<StatsPeriod, string>;

  function pickPeriod(period: StatsPeriod) {
    if (period === statsStore.period) return;
    statsStore.period = period;
    loader.load();
  }
</script>

<div class="stats-view">
  <div class="segmented pick-one stats-period" use:slideMark={statsStore.period} role="group" aria-label={t('stats.period')}>
    {#each STATS_PERIODS as period (period)}
      <button class:active={statsStore.period === period} aria-pressed={statsStore.period === period} onclick={() => pickPeriod(period)}>
        {t(PERIOD_LABELS[period])}
      </button>
    {/each}
  </div>
  {#if loader.loading}
    <div class="empty-state motion-wait"><span class="spinner"></span> {t('stats.loading')}</div>
  {:else if loader.loadFailed}
    <div class="empty-state motion-content">{t('common.loadFailed')}</div>
  {:else if totalCommits === 0}
    <div class="empty-state motion-content">{statsStore.period === 'all' ? t('graph.noCommits') : t('stats.noCommits')}</div>
  {:else}
    <div class="stats-sections motion-content" use:fadeOnChange={statsStore.period}>
      <StatsContributors {byAuthor} {totalCommits} bind:showAll={showAllAuthors} />
      <StatsHeatmap {byWeekdayHour} {totalCommits} />
    </div>
  {/if}
</div>

<style>
  .stats-view {
    display: flex;
    flex-direction: column;
    gap: 1.2rem;
    height: 100%;
    overflow-y: auto;
    padding: 1.4rem;
  }

  .stats-period {
    align-self: flex-end;
    flex-shrink: 0;
  }

  /* Side by side when each section gets at least 480px, stacked otherwise.
     Both fill the panel, and the heatmap's square cells don't grow huge in a
     wide one. */
  .stats-sections {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 48rem), 1fr));
    gap: 1.4rem;
  }
</style>
