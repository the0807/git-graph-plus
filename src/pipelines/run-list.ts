import { RUNS_PER_PAGE } from './api-pages';
import { goesOn, isActive } from './status';
import type { PipelineRun } from './types';

export interface RunPage {
  runs: PipelineRun[];
  hasMore: boolean;
}

export const latestFirst = (a: PipelineRun, b: PipelineRun) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : Number(b.id) - Number(a.id));

/**
 * The runs of one remote on screen. Only the first page is asked for again
 * while they change; the older pages the user loaded stay as they were.
 */
export class RunList {
  /** The latest first. */
  runs: PipelineRun[] = [];
  pages = 1;
  hasMore = false;
  /** Per commit asked for by its hash: in which update that last was. */
  private readonly asked = new Map<string, number>();
  private updates = 0;

  get(id: string): PipelineRun | undefined {
    return this.runs.find(run => run.id === id);
  }

  /** The runs still going on when last seen that `first`, a new first page, says
   *  nothing about: they have to be asked for by their commit. Those asked for
   *  longest ago come first. `held`: also the ones that wait for somebody. */
  unheard(first: readonly PipelineRun[], held = false): PipelineRun[] {
    const heard = new Set(first.map(run => run.id));
    const last = (run: PipelineRun) => this.asked.get(run.hash) ?? 0;
    return this.runs.filter(run => (held ? isActive(run.state) : goesOn(run)) && !heard.has(run.id)).sort((a, b) => last(a) - last(b));
  }

  /** Whether all runs of a commit are here and have ended. New ones come in
   *  on the first page. */
  isSettled(hash: string): boolean {
    if (!this.asked.has(hash)) return false;
    const runs = this.runs.filter(run => run.hash === hash);
    return runs.length > 0 && !runs.some(goesOn);
  }

  /**
   * Take in new pages: the first one, and any that follow the last one here.
   * `byCommit` are the runs of the commits `asked` for by hash. Runs of the
   * user's `own` commits stay on the list however old they are.
   */
  update([first, ...next]: readonly RunPage[], byCommit: readonly PipelineRun[], { asked = [], own = [] }: { asked?: readonly string[]; own?: readonly string[] } = {}): void {
    this.updates++;
    for (const hash of asked) this.asked.set(hash, this.updates);
    const owned = new Set(own);
    const known = new Map(this.runs.map(run => [run.id, run]));
    let more = next;
    if (known.size > 0 && first.runs.length === RUNS_PER_PAGE && !first.runs.some(run => known.has(run.id))) {
      // A gap of unknown runs lies between: start over.
      for (const run of this.runs) if (!owned.has(run.hash)) known.delete(run.id);
      more = [];
      this.pages = 1;
    }
    // One that its commit no longer has is gone; of others nothing is known.
    for (const run of this.unheard(first.runs, true)) if (asked.includes(run.hash)) known.delete(run.id);
    for (const run of [first, ...more].flatMap(page => page.runs).concat(byCommit)) known.set(run.id, run);
    if (more.length > 0) this.pages += more.length;
    if (more.length > 0 || this.pages === 1) this.hasMore = (more.at(-1) ?? first).hasMore;

    const pinned = new Set(byCommit.map(run => run.id));
    const all = [...known.values()].sort(latestFirst);
    const limit = this.pages * RUNS_PER_PAGE;
    if (all.length > limit) {
      const kept = all.filter((run, i) => i < limit || pinned.has(run.id) || owned.has(run.hash));
      if (kept.length < all.length) this.hasMore = true;
      this.runs = kept;
    } else {
      this.runs = all;
    }
  }
}
