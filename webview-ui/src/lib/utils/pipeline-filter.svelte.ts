import { uiPrefs } from '../stores/uiPrefs.svelte';
import type { PipelineRun, PipelineState } from '../../../../src/pipelines/types';

/** Names what a run is of: a tag can be called what a branch is. */
export const refKey = (run: Pick<PipelineRun, 'ref' | 'refKind'>): string => `${run.refKind} ${run.ref}`;

const isRequestKey = (key: string) => key.startsWith('request ');

/** Which runs by what they are of: those of some refs (each a `refKey`), only
 *  those of pull and merge requests, or all but those. */
export type PipelineScope = { kind: 'refs'; keys: ReadonlySet<string> } | { kind: 'requests' } | { kind: 'no-requests' };

function isInScope(run: PipelineRun, scope: PipelineScope): boolean {
  if (scope.kind === 'refs') return scope.keys.has(refKey(run));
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

  private get refKeys(): ReadonlySet<string> {
    return this.scope?.kind === 'refs' ? this.scope.keys : new Set();
  }

  private set refKeys(keys: ReadonlySet<string>) {
    this.scope = keys.size > 0 ? { kind: 'refs', keys } : null;
  }

  hasRef(key: string): boolean {
    return this.refKeys.has(key);
  }

  /** How many refs are picked: of requests, or of branches and tags. */
  refCount(ofRequests: boolean): number {
    return [...this.refKeys].filter(key => isRequestKey(key) === ofRequests).length;
  }

  toggleRef(key: string): void {
    const next = new Set(this.refKeys);
    if (!next.delete(key)) next.add(key);
    this.refKeys = next;
  }

  /** Drop the picked requests, or the picked branches and tags. */
  clearRefs(ofRequests: boolean): void {
    if (this.scope?.kind !== 'refs') return;
    this.refKeys = new Set([...this.refKeys].filter(key => isRequestKey(key) !== ofRequests));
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
