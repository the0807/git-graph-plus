import { statsStore } from '../stores/stats.svelte';
import type { ExtensionMessage } from '../vscode-api';
import { onHostMessage, requestFromHost, type HostRequest } from './host-request';

// Reading every commit can take a while on a large repo.
const STATS_TIMEOUT_MS = 5 * 60_000;

/** Reads the statistics into statsStore, and again when the commits change. */
export class StatsLoader {
  /** Nothing to show until the first answer. */
  loading = $state(statsStore.current === null);
  /** The statistics couldn't be read (git failed or the host didn't answer). */
  loadFailed = $state(false);
  private request: HostRequest<unknown> | null = null;
  // A ref change that came in while a reload was running: read once more after it.
  private reloadAgain = false;

  /** Load, and follow the repository until the returned cleanup runs. */
  start(): () => void {
    const stopListening = onHostMessage(msg => this.handleMessage(msg));
    this.load();
    return () => { stopListening(); this.request?.cancel(); };
  }

  /** Read the stats. Numbers already shown (a ref change, or the tab opened
   *  again) stay up meanwhile; without any it spins. */
  load(): void {
    this.loading = statsStore.current === null;
    this.loadFailed = false;
    this.reloadAgain = false;
    this.request?.cancel();
    const period = statsStore.period;
    const req = requestFromHost('statsData', requestId => ({ type: 'getStats', payload: { requestId, period } }), STATS_TIMEOUT_MS);
    this.request = req;
    const done = () => {
      this.request = null;
      if (this.reloadAgain) this.load();
    };
    req.promise.then(({ stats }) => {
      this.loading = false;
      if (stats) {
        statsStore.set(period, stats);
      } else {
        this.loadFailed = true;
      }
      done();
    }, () => { this.loading = false; this.loadFailed = true; done(); });
  }

  private handleMessage(msg: ExtensionMessage): void {
    if (msg.type !== 'repoChanged') return;
    const { what } = msg.payload;
    if (what === 'repo') {
      // Another repo: its numbers replace these, so don't show them meanwhile.
      statsStore.clear();
      this.load();
    } else if (what === 'refs' || what === 'unknown') {
      // Each reload walks all history, and a fetch or an autofetch moves
      // refs often: one reload at a time, the latest change read after it.
      if (this.request) this.reloadAgain = true;
      else this.load();
    }
    // A save ('status') or an operation's state can't change the commits.
  }
}
