import type { RepoStats } from '../../../../src/git/git-stats';

/**
 * The last statistics read for the active repo. The Stats view goes away with
 * its tab; coming back shows these at once while it reads them again, as
 * walking all history can take a while. Dropped on a repo switch, also one
 * made while another tab is open (see `applyStoreMessage`).
 */
class StatsStore {
  stats = $state.raw<RepoStats | null>(null);

  clear(): void {
    this.stats = null;
  }
}

export const statsStore = new StatsStore();
