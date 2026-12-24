import { UNCOMMITTED_HASH } from '../../../../src/git/uncommitted';
import { getVsCodeApi } from '../vscode-api';

/** Picking the two ends of a bisect in the graph: the bad commit from its
 *  menu, then the good one with a click. */
export class BisectPick {
  /** The bad end, while the good one is waited for. */
  bad = $state<string | null>(null);
  /** The ends of the bisect started here. */
  startBad = $state<string | null>(null);
  startGood = $state<string | null>(null);

  /** Start with this row if a good commit is waited for; true when the pick is
   *  what the click or key was for. The uncommitted row is no commit, so the
   *  pick stays open. */
  pickGood(hash: string): boolean {
    if (!this.bad || this.bad === hash) return false;
    if (hash !== UNCOMMITTED_HASH) this.start(this.bad, hash);
    return true;
  }

  start(bad: string, good: string): void {
    this.bad = null;
    this.startBad = bad;
    this.startGood = good;
    getVsCodeApi().postMessage({ type: 'bisectStart', payload: { bad, good } });
  }

  /** No bisect is running: forget its ends. */
  clear(): void {
    this.bad = null;
    this.startBad = null;
    this.startGood = null;
  }
}
