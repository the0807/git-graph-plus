import type { PipelineRun, PipelineState, RunsFilter } from '../../../../src/pipelines/types';
import { uiPrefs } from '../stores/uiPrefs.svelte';

/** Names what a run is of: a tag can be called what a branch is. */
export const refKey = (run: Pick<PipelineRun, 'ref' | 'refKind'>): string => `${run.refKind} ${run.ref}`;

/** A pull request's run is also one of its branch, where the forge names that. */
const branchKey = (run: PipelineRun) => refKey({ ref: run.ref, refKind: run.refKind === 'request' ? 'branch' : run.refKind });

const MIN_TEXT = 2;

/** What the Pipelines view's search bar limits the runs to, and its open menus. */
export class PipelineFilter {
  query = $state('');
  /** Each a `refKey`. */
  private refKeys = $state.raw<ReadonlySet<string>>(new Set());
  private requestsOnly = $state(false);
  states = $state.raw<ReadonlySet<PipelineState>>(new Set());
  refOpen = $state(false);
  refQuery = $state('');
  requestOpen = $state(false);
  stateOpen = $state(false);
  remoteOpen = $state(false);

  hasRef(key: string): boolean {
    return this.refKeys.has(key);
  }

  get refCount(): number {
    return this.refKeys.size;
  }

  toggleRef(key: string): void {
    const next = new Set(this.refKeys);
    if (!next.delete(key)) next.add(key);
    this.refKeys = next;
  }

  clearRefs(): void {
    this.refKeys = new Set();
  }

  /** Whether the runs of pull requests are the only ones, or left out. */
  get requests(): 'only' | 'hide' | null {
    return this.requestsOnly ? 'only' : uiPrefs.hidePipelineRequests ? 'hide' : null;
  }

  /** Hiding them is kept until the user changes it; the other is for now. */
  set requests(choice: 'only' | 'hide' | null) {
    this.requestsOnly = choice === 'only';
    if ((choice === 'hide') !== uiPrefs.hidePipelineRequests) uiPrefs.set({ hidePipelineRequests: choice === 'hide' });
  }

  get active(): boolean {
    return this.query.trim() !== '' || this.refKeys.size > 0 || this.requests !== null || this.states.size > 0;
  }

  /** What to look for among all the remote's runs; null when there is nothing
   *  for the host to find: it can't leave requests out. `byText`: whether it is
   *  to look for the text too, which takes a login. */
  wanted(byText: boolean): RunsFilter | null {
    const { requestsOnly } = this;
    const query = this.query.trim();
    // A single letter is in nearly all.
    const text = byText && query.length >= MIN_TEXT ? query : '';
    const refs = [...new Set([...this.refKeys].map(key => key.slice(key.indexOf(' ') + 1)))];
    return text || refs.length > 0 || requestsOnly || this.states.size > 0 ? { text, refs, requestsOnly, states: [...this.states] } : null;
  }

  reset(): void {
    this.query = '';
    this.refKeys = new Set();
    this.requestsOnly = false;
    this.states = new Set();
    this.closeMenus();
  }

  get menuOpen(): boolean {
    return this.refOpen || this.requestOpen || this.stateOpen || this.remoteOpen;
  }

  closeMenus(): void {
    this.refQuery = '';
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
    const { requests } = this;
    if (!this.active) return runs;
    return runs.filter(run => {
      if (this.refKeys.size > 0 && !this.refKeys.has(branchKey(run))) return false;
      if (requests && (run.refKind === 'request') !== (requests === 'only')) return false;
      if (this.states.size > 0 && !this.states.has(run.state)) return false;
      return !q || [run.name, `#${run.number}`, run.ref, run.hash, titleOf(run), run.actor].some(text => text.toLowerCase().includes(q));
    });
  }
}
