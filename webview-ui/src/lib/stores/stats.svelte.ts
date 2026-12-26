import { SvelteMap } from 'svelte/reactivity';
import type { RepoStats, StatsPeriod } from '../../../../src/git/git-stats';

/**
 * The last statistics read for the active repo, per period, and the period
 * picked. The Stats view goes away with
 * its tab; coming back shows these at once while it reads them again, as
 * walking all history can take a while. Dropped on a repo switch, also one
 * made while another tab is open (see `applyStoreMessage`).
 */
class StatsStore {
  period = $state<StatsPeriod>('all');
  /** The bars grow the first time only, not on every visit of the tab. */
  barsShown = false;
  private byPeriod = new SvelteMap<StatsPeriod, RepoStats>();

  /** The numbers of the picked period, or null when none were read yet. */
  get current(): RepoStats | null {
    return this.byPeriod.get(this.period) ?? null;
  }

  set(period: StatsPeriod, stats: RepoStats): void {
    this.byPeriod.set(period, stats);
  }

  /** Drop the numbers; the picked period stays. */
  clear(): void {
    this.byPeriod.clear();
  }
}

export const statsStore = new StatsStore();
