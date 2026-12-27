import { rowHeight } from '../graph-viewport';
import { commitStore } from '../stores/commits.svelte';
import { graphViewStore } from '../stores/graph-view';
import type { CommitGraphData } from '../types';
import { nextFill } from './auto-load';

/** How long the graph stays as it is while more is loaded to fill the next one. */
export const HOLD_MS = 400;

/**
 * Folded rows (Simplify, collapsed merges) can leave the graph's view empty
 * until more history is loaded. Such a log is kept back while the rest comes,
 * so that the graph changes once instead of emptying and filling up in steps.
 */
export class GraphFill {
  private held: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** More was asked for, to fill the view. */
  private filling = false;

  constructor(private readonly request: (limit: number) => void) {}

  /** `show` the log now, or once the view can be filled. `filled` tells that
   *  it is not just more history at the end of the one on screen. */
  receive(data: CommitGraphData, show: (filled: boolean) => void): void {
    const next = this.nextLimit(data);
    if (next === null) {
      const filled = this.filling;
      this.drop();
      show(filled);
      return;
    }
    this.filling = true;
    this.held = () => show(true);
    // The button that asked for this shows that it was heard.
    if (data.simplifyGraph !== undefined) commitStore.simplifyGraph = data.simplifyGraph;
    commitStore.setLoadingMore(true);
    this.request(next);
    // From the first one kept back: a slow repository shows what it has.
    this.timer ??= setTimeout(() => {
      this.showHeld();
      // The answer is still to come.
      commitStore.setLoadingMore(true);
    }, HOLD_MS);
  }

  /** No more is coming: show what there is. */
  fail(): void {
    this.showHeld();
    this.filling = false;
  }

  /** Forget the log kept back: another one takes its place. */
  drop(): void {
    this.stopTimer();
    this.held = null;
    this.filling = false;
  }

  private nextLimit(data: CommitGraphData): number | null {
    // A jump goes to its row at once, and a log on its way may fill the view.
    if (!data.hasMore || data.slice || data.reveal) return null;
    if (data.viewOnly && (commitStore.loading || commitStore.loadingMore)) return null;
    return nextFill(data.commits.length * rowHeight(), graphViewStore.heightToFill, data.currentLimit ?? 0);
  }

  private showHeld(): void {
    const { held } = this;
    this.stopTimer();
    this.held = null;
    held?.();
  }

  private stopTimer(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
