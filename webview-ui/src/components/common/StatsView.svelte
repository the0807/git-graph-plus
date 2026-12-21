<script lang="ts">
  import { onHostMessage, requestFromHost, type HostRequest } from '../../lib/utils/host-request';
  import type { ExtensionMessage } from '../../lib/vscode-api';
  import { onMount } from 'svelte';
  import { displayName } from '../../lib/utils/github-login';
  import { formatShare } from '../../lib/utils/share';
  import { avatarStore } from '../../lib/stores/avatars.svelte';
  import { t, i18n } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import LoadMoreButton from './LoadMoreButton.svelte';

  import { STATS_PERIODS, type StatsPeriod } from '../../../../src/git/git-stats';
  import { statsStore } from '../../lib/stores/stats.svelte';

  // Short weekday names in the UI language, Sunday first (index = git's
  // weekday). 2023-01-01 was a Sunday.
  const WEEKDAYS = $derived.by(() => {
    const fmt = new Intl.DateTimeFormat(i18n.locale, { weekday: 'short', timeZone: 'UTC' });
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2023, 0, 1 + i))));
  });
  const fmtCount = (n: number) => n.toLocaleString(i18n.locale);
  const hh = (h: number) => h.toString().padStart(2, '0');

  // Theme chart color, faded by intensity (was a fixed rgba blue).
  function heatFill(intensity: number): string {
    return `color-mix(in srgb, var(--vscode-charts-blue, #63b0f4) ${Math.round((0.15 + intensity * 0.85) * 100)}%, transparent)`;
  }

  // Avatars for the top contributors only: a large repo has thousands of
  // authors, and asking for every one would flood Gravatar and push the
  // graph's avatars out of the host's cache.
  const AVATAR_AUTHORS = 50;
  // Rows shown until "Show all": a repo can have tens of thousands of authors.
  const AUTHOR_LIMIT = 500;
  let showAllAuthors = $state(false);

  const byAuthor = $derived(statsStore.current?.byAuthor ?? []);
  const byWeekdayHour = $derived(statsStore.current?.byWeekdayHour ?? []);
  // Nothing to show until the first answer.
  let loading = $state(statsStore.current === null);
  // The statistics couldn't be read (git failed or the host didn't answer).
  let loadFailed = $state(false);
  let maxHeatCount = $derived(Math.max(1, ...byWeekdayHour.map(s => s.count)));

  // Reading every commit can take a while on a large repo.
  const STATS_TIMEOUT_MS = 5 * 60_000;
  let request: HostRequest<unknown> | null = null;
  // A ref change that came in while a reload was running: read once more after it.
  let reloadAgain = false;

  /** Read the stats. Numbers already shown (a ref change, or the tab opened
   *  again) stay up meanwhile; without any it spins. */
  function load() {
    loading = statsStore.current === null;
    loadFailed = false;
    reloadAgain = false;
    request?.cancel();
    const period = statsStore.period;
    const req = requestFromHost('statsData', requestId => ({ type: 'getStats', payload: { requestId, period } }), STATS_TIMEOUT_MS);
    request = req;
    const done = () => {
      request = null;
      if (reloadAgain) load();
    };
    req.promise.then(({ stats }) => {
      loading = false;
      if (stats) {
        statsStore.set(period, stats);
      } else {
        loadFailed = true;
      }
      done();
    }, () => { loading = false; loadFailed = true; done(); });
  }

  const PERIOD_LABELS = {
    month: 'stats.periodMonth',
    year: 'stats.periodYear',
    all: 'stats.periodAll',
  } as const satisfies Record<StatsPeriod, string>;

  function pickPeriod(period: StatsPeriod) {
    if (period === statsStore.period) return;
    statsStore.period = period;
    load();
  }

  onMount(() => {
    function handleMessage(msg: ExtensionMessage) {
      if (msg.type !== 'repoChanged') return;
      const { what } = msg.payload;
      if (what === 'repo') {
        // Another repo: its numbers replace these, so don't show them meanwhile.
        statsStore.clear();
        load();
      } else if (what === 'refs' || what === 'unknown') {
        // Each reload walks all history, and a fetch or an autofetch moves
        // refs often: one reload at a time, the latest change read after it.
        if (request) reloadAgain = true;
        else load();
      }
      // A save ('status') or an operation's state can't change the commits.
    }
    const stopListening = onHostMessage(handleMessage);
    load();
    return () => { stopListening(); request?.cancel(); };
  });

  function getHeatColor(count: number): string {
    if (count === 0) return 'rgba(128,128,128,0.08)';
    return heatFill(Math.min(count / maxHeatCount, 1));
  }

  // (weekday*24+hour) → count, so the 168-cell heatmap is O(1) per cell instead
  // of a linear find() over byWeekdayHour each time (~28k comparisons/render).
  let heatMap = $derived.by(() => {
    const m = new Map<number, number>();
    for (const s of byWeekdayHour) m.set(s.weekday * 24 + s.hour, s.count);
    return m;
  });

  function getHeatCount(weekday: number, hour: number): number {
    return heatMap.get(weekday * 24 + hour) ?? 0;
  }

  let totalCommits = $derived(byAuthor.reduce((sum, a) => sum + a.count, 0));
  let maxCount = $derived(byAuthor[0]?.count || 1);
</script>

<div class="stats-view">
  <div class="segmented stats-period" role="group" aria-label={t('stats.period')}>
    {#each STATS_PERIODS as period (period)}
      <button class:active={statsStore.period === period} aria-pressed={statsStore.period === period} onclick={() => pickPeriod(period)}>
        {t(PERIOD_LABELS[period])}
      </button>
    {/each}
  </div>
  {#if loading}
    <div class="empty-state"><span class="spinner"></span> {t('stats.loading')}</div>
  {:else if loadFailed}
    <div class="empty-state">{t('common.loadFailed')}</div>
  {:else if totalCommits === 0}
    <div class="empty-state">{t('graph.noCommits')}</div>
  {:else}
    <div class="stats-sections">
      <!-- Contributors -->
      <div class="stats-section">
        <div class="section-header">
          <h3 class="stats-title">{t('stats.contributors', { count: byAuthor.length })}</h3>
          <span class="stats-subtitle">{t('stats.totalCommits', { count: fmtCount(totalCommits) })}</span>
        </div>
        <div class="author-list">
          {#each showAllAuthors ? byAuthor : byAuthor.slice(0, AUTHOR_LIMIT) as author, i}
            <div class="author-row">
              <span class="author-rank">#{i + 1}</span>
              {#if avatarStore.enabled}
                {#if i < AVATAR_AUTHORS}
                  <img class="author-avatar" src={avatarStore.url(author.email)} alt="" />
                {:else}
                  <span class="author-avatar"></span>
                {/if}
              {/if}
              <div class="author-info">
                <span class="author-name truncate">{displayName(author.author, author.email)}</span>
                <div class="author-bar-container">
                  <div class="author-bar" style="width: {(author.count / maxCount) * 100}%"></div>
                </div>
              </div>
              <span class="author-count">{fmtCount(author.count)}</span>
              <span class="author-percent">{formatShare(author.count, totalCommits)}</span>
            </div>
          {/each}
        </div>
        {#if !showAllAuthors && byAuthor.length > AUTHOR_LIMIT}
          <LoadMoreButton label={t('stats.showAllContributors', { count: fmtCount(byAuthor.length) })} loading={false} onclick={() => { showAllAuthors = true; }} />
        {/if}
      </div>

      <!-- Heatmap -->
      <div class="stats-section">
        <div class="section-header">
          <h3 class="stats-title">{t('stats.commitsByDayHour', { count: fmtCount(totalCommits) })}</h3>
          <!-- What the numbers cover: `git log --all --no-merges`, binned by the
               hour in each author's own timezone (said in the tooltip). -->
          <span class="stats-subtitle" use:tooltip={t('stats.scopeTooltip')}>{t('stats.scope')}</span>
        </div>
        <div class="heatmap-container">
          <div class="heatmap">
            <div class="heatmap-header">
              <div class="heatmap-label"></div>
              {#each Array(24) as _, h}
                <div class="heatmap-hour" class:minor={h % 3 !== 0}>{hh(h)}</div>
              {/each}
            </div>
            {#each Array(7) as _, d}
              <div class="heatmap-row">
                <div class="heatmap-label">{WEEKDAYS[d]}</div>
                {#each Array(24) as _, h}
                  {@const count = getHeatCount(d, h)}
                  <div
                    class="heatmap-cell"
                    style="background: {getHeatColor(count)}"
                    use:tooltip={t('stats.heatCell', { day: WEEKDAYS[d], hour: hh(h), count: fmtCount(count) })}
                  ></div>
                {/each}
              </div>
            {/each}
          </div>
          <div class="heatmap-legend">
            <span class="heatmap-legend-label">{t('stats.less')}</span>
            {#each [0, 0.25, 0.5, 0.75, 1] as intensity}
              <div class="heatmap-legend-cell" style="background: {intensity === 0 ? 'rgba(128,128,128,0.08)' : heatFill(intensity)}"></div>
            {/each}
            <span class="heatmap-legend-label">{t('stats.more')}</span>
          </div>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .stats-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow-y: auto;
    padding: 20px;
  }

  .stats-period {
    align-self: flex-end;
    flex-shrink: 0;
    font-size: 11px;
  }

  /* Side by side when each section gets at least 480px, stacked otherwise.
     Both fill the panel, and the heatmap's square cells don't grow huge in a
     wide one. */
  .stats-sections {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 480px), 1fr));
    gap: 28px 32px;
    align-items: start;
  }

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
    transition: width 0.3s;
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

  /* ---- Heatmap ---- */
  /* Square cells flex with the section instead of having a fixed width: a
     fixed grid centered in a narrower panel overflowed on both sides, and the
     left half (weekday labels) couldn't be scrolled to. */
  .heatmap-container {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    container-type: inline-size;
  }

  .heatmap {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
  }

  .heatmap-header, .heatmap-row {
    display: flex;
    gap: 2px;
    align-items: center;
  }

  .heatmap-label {
    width: 36px;
    font-size: 10px;
    color: var(--text-secondary);
    text-align: right;
    flex-shrink: 0;
    padding-right: 4px;
  }

  .heatmap-hour {
    flex: 1 1 0;
    min-width: 0;
    overflow: visible;
    white-space: nowrap;
    font-size: 9px;
    color: var(--text-secondary);
    text-align: center;
    opacity: 0.6;
  }

  /* Too narrow for every hour label: keep 00, 03, 06, ... */
  @container (max-width: 480px) {
    .heatmap-hour.minor { visibility: hidden; }
  }

  .heatmap-cell {
    flex: 1 1 0;
    min-width: 0;
    aspect-ratio: 1;
    border-radius: 3px;
    cursor: default;
    transition: transform 0.1s;
  }

  .heatmap-cell:hover {
    transform: scale(1.2);
    outline: 1px solid var(--text-secondary);
    z-index: 1;
  }

  .heatmap-legend {
    display: flex;
    align-items: center;
    gap: 3px;
    padding-left: 40px;
  }

  .heatmap-legend-label {
    font-size: 10px;
    color: var(--text-secondary);
    padding: 0 4px;
  }

  .heatmap-legend-cell {
    width: 14px;
    height: 14px;
    border-radius: 2px;
  }
</style>
