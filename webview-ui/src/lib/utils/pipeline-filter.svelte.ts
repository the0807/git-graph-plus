import type { PipelineRun, PipelineState } from '../../../../src/pipelines/types';

/** Names what a run is of: a tag can be called what a branch is. */
export const refKey = (run: Pick<PipelineRun, 'ref' | 'refKind'>): string => `${run.refKind} ${run.ref}`;

/** What the Pipelines view's search bar limits the runs to, and its open menus. */
export class PipelineFilter {
  query = $state('');
  /** A `refKey`. */
  ref = $state<string | null>(null);
  states = $state.raw<ReadonlySet<PipelineState>>(new Set());
  refOpen = $state(false);
  refQuery = $state('');
  stateOpen = $state(false);
  remoteOpen = $state(false);

  get active(): boolean {
    return this.query.trim() !== '' || this.ref !== null || this.states.size > 0;
  }

  reset(): void {
    this.query = '';
    this.ref = null;
    this.states = new Set();
    this.refQuery = '';
    this.refOpen = this.stateOpen = this.remoteOpen = false;
  }

  toggleState(state: PipelineState): void {
    const next = new Set(this.states);
    if (!next.delete(state)) next.add(state);
    this.states = next;
  }

  /** `titleOf`: what the list shows for a run's commit. */
  apply(runs: readonly PipelineRun[], titleOf: (run: PipelineRun) => string): readonly PipelineRun[] {
    const q = this.query.trim().toLowerCase();
    if (!this.active) return runs;
    return runs.filter(run => {
      if (this.ref !== null && refKey(run) !== this.ref) return false;
      if (this.states.size > 0 && !this.states.has(run.state)) return false;
      return !q || [run.name, `#${run.number}`, run.ref, run.hash, titleOf(run), run.actor].some(text => text.toLowerCase().includes(q));
    });
  }
}
