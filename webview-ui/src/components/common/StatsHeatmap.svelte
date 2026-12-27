<script lang="ts">
  // Commits by weekday and hour.
  import type { HourStat } from '../../../../src/git/git-stats';
  import { tooltip } from '../../lib/actions/tooltip';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import StatsSection from './StatsSection.svelte';

  interface Props {
    byWeekdayHour: HourStat[];
    totalCommits: number;
  }

  let { byWeekdayHour, totalCommits }: Props = $props();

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

  const maxHeatCount = $derived(Math.max(1, ...byWeekdayHour.map(s => s.count)));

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
</script>

<!-- What the numbers cover: `git log --all --no-merges`, binned by the
     hour in each author's own timezone (said in the tooltip). -->
<StatsSection title={t('stats.commitsByDayHour', { count: fmtCount(totalCommits) })} subtitle={t('stats.scope')} subtitleTooltip={t('stats.scopeTooltip')}>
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
              class="heatmap-cell motion-moves"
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
</StatsSection>

<style>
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
    transition: transform var(--motion-hover);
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
