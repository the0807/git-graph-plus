import { uiPrefs } from '../stores/uiPrefs.svelte';
import type { PipelineRun, PipelineState } from '../../../../src/pipelines/types';

/** Names what a run is of: a tag can be called what a branch is. */
export const refKey = (run: Pick<PipelineRun, 'ref' | 'refKind'>): string => `${run.refKind} ${run.ref}`;

/** Which runs by what they are of: one ref's (a `refKey`), only those of pull
 *  and merge requests, or all but those. */
export type PipelineScope = { kind: 'ref'; key: string } | { kind: 'requests' } | { kind: 'no-requests' };

function isInScope(run: PipelineRun, scope: PipelineScope): boolean {
  if (scope.kind === 'ref') return refKey(run) === scope.key;
  return (run.refKind === 'request') === (scope.kind === 'requests');
}

/** What the Pipelines view's search bar limits the runs to, and its open menus. */
export class PipelineFilter {
  query = $state('');
  private picked = $state.raw<PipelineScope | null>(null);
  states = $state.raw<ReadonlySet<PipelineState>>(new Set());
  refOpen = $state(false);
  refQuery = $state('');
  requestOpen = $state(false);
  requestQuery = $state('');
  stateOpen = $state(false);
  remoteOpen = $state(false);

  /** What the user picked, else whether they keep requests hidden. */
  get scope(): PipelineScope | null {
    return this.picked ?? (uiPrefs.hidePipelineRequests ? { kind: 'no-requests' } : null);
  }

  set scope(scope: PipelineScope | null) {
    this.picked = scope;
  }

  get active(): boolean {
    return this.query.trim() !== '' || this.scope !== null || this.states.size > 0;
  }

  reset(): void {
    this.query = '';
    this.scope = null;
    this.states = new Set();
    this.closeMenus();
  }

  get menuOpen(): boolean {
    return this.refOpen || this.requestOpen || this.stateOpen || this.remoteOpen;
  }

  closeMenus(): void {
    this.refQuery = this.requestQuery = '';
    this.refOpen = this.requestOpen = this.stateOpen = this.remoteOpen = false;
  }

  toggleState(state: PipelineState): void {
    const next = new Set(this.states);
    if (!next.delete(state)) next.add(state);
    this.states = next;
  }

  /** `titleOf`: what the list shows for a run's commit. */
  apply(runs: readonly PipelineRun[], titleOf: (run: PipelineRun) => string): readonly PipelineRun[] {
    const q = this.query.trim().toLowerCase();
    const { scope } = this;
    if (!this.active) return runs;
    return runs.filter(run => {
      if (scope && !isInScope(run, scope)) return false;
      if (this.states.size > 0 && !this.states.has(run.state)) return false;
      return !q || [run.name, `#${run.number}`, run.ref, run.hash, titleOf(run), run.actor].some(text => text.toLowerCase().includes(q));
    });
  }
}
