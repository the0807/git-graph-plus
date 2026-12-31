import type { RepoChange } from '../git/types';

/** For as long the graph goes on as if it were looked at: whoever goes back and
 *  forth between two tabs or two apps finds it up to date. */
export const AWAY_MS = 30_000;

/** What a refresh for one of them shows of the others: the first one here wins. */
const BY_WEIGHT: readonly RepoChange[] = ['refs', 'unknown', 'operation', 'status'];

/** Whether somebody looks at the graph, and what they missed. */
export class PanelAttention {
  private hiddenSince: number | null;
  private unfocusedSince: number | null = null;
  private missed: RepoChange | null = null;

  constructor(visible: boolean) {
    this.hiddenSince = visible ? null : Date.now();
  }

  /** The user has been in another app for a while. The graph can still be on screen. */
  get away(): boolean {
    return this.unfocusedSince !== null && Date.now() - this.unfocusedSince >= AWAY_MS;
  }

  /** Returns the change to show now, if some came while the tab was hidden. */
  onVisibility(visible: boolean): RepoChange | null {
    if (!visible) {
      this.hiddenSince ??= Date.now();
      return null;
    }
    this.hiddenSince = null;
    const { missed } = this;
    this.missed = null;
    return missed;
  }

  /** Returns whether the user comes back after a while. */
  onWindowFocus(focused: boolean): boolean {
    const back = focused && this.away;
    if (focused) this.unfocusedSince = null;
    else this.unfocusedSince ??= Date.now();
    return back;
  }

  /** Whether the tab has been hidden for a while: `what` changed then waits
   *  until it is shown, however often that is. */
  defer(what: RepoChange): boolean {
    if (this.hiddenSince === null || Date.now() - this.hiddenSince < AWAY_MS) return false;
    const { missed } = this;
    this.missed = BY_WEIGHT.find(change => change === what || change === missed) ?? what;
    return true;
  }

  /** Another repository is shown, all of it. */
  reset(): void {
    this.missed = null;
  }
}
