import { commitState, currentRuns } from '../../../../src/pipelines/status';
import { isUncommittedRow } from '../../../../src/git/uncommitted';
import type { PipelineRun, PipelinesData, PipelineState, RunAttempt } from '../../../../src/pipelines/types';
import { getVsCodeApi, type WebviewMessage } from '../vscode-api';
import { runTitle } from '../pipeline-title';
import { PipelineFilter } from '../utils/pipeline-filter.svelte';
import { PipelineSearch } from '../utils/pipeline-search.svelte';
import { CommitRuns } from './commit-runs.svelte';
import { uiStore } from './ui.svelte';

type Change = Extract<WebviewMessage, { type: 'rerunPipeline' | 'cancelPipeline' | 'changeJob' }>;

const NO_RUNS: readonly PipelineRun[] = [];

/** The CI pipelines of the active repo: what the graph's icons and the
 *  Pipelines view show. The host follows them and posts each change. */
class PipelineStore {
  /** Raw, as it is only ever replaced. Null until the host's first answer. */
  data = $state.raw<PipelinesData | null>(null);
  /** The run picked in the list, or opened from the graph. */
  selectedRunId = $state<string | null>(null);
  /** The job whose log is shown, and its run. */
  pickedJob = $state.raw<{ remote: string; runId: string; id: string; name?: string; earlier: boolean } | null>(null);
  /** The earlier attempt shown of a run; null for the latest. */
  pickedAttempt = $state.raw<{ remote: string; runId: string; attempt: RunAttempt } | null>(null);
  /** What the list is limited to, and what was found for that: kept while
   *  another view is shown. */
  readonly filter = new PipelineFilter();
  readonly search = new PipelineSearch();
  /** Whether the host was asked to add the opened commit's runs to the list. */
  opening = $state(false);
  /** The runs of commits the list doesn't go back to. */
  readonly commits = new CommitRuns();
  /** Counts the host's looks, so what shows a run's details looks again too. */
  polls = $state(0);

  /** The rerun or cancel the host was asked for and hasn't answered. */
  changing = $state<Change['type'] | null>(null);

  // Once per answer: every row of the graph looks itself up here.
  private readonly byHash = $derived.by(() => {
    const byHash = new Map<string, PipelineRun[]>();
    for (const run of this.data?.state === 'ready' ? this.data.runs : NO_RUNS) {
      const runs = byHash.get(run.hash);
      if (runs) runs.push(run);
      else byHash.set(run.hash, [run]);
    }
    return byHash;
  });
  private readonly states = $derived(new Map([...this.byHash].map(([hash, runs]) => [hash, commitState(runs)])));

  /** Those of the list, which are the newer ones, and any found beside them. */
  runsOf(hash: string): readonly PipelineRun[] {
    const listed = this.byHash.get(hash);
    const found = this.commits.of(hash);
    if (!listed || !found) return listed ?? found ?? NO_RUNS;
    return [...listed, ...found.filter(run => !listed.some(other => other.id === run.id))];
  }

  stateOf(hash: string): PipelineState | null {
    return this.commits.of(hash) ? commitState(this.runsOf(hash)) : this.states.get(hash) ?? null;
  }

  /** Whether all runs of a commit made then are here, or as many as the first
   *  page has: one that passed may have others that failed. */
  covers(committedAt: string): boolean {
    const from = this.data?.state === 'ready' ? this.data.coveredFrom : undefined;
    return from === undefined || Date.parse(committedAt) > Date.parse(from);
  }

  /** The remote to ask for a commit's runs; null when there are none to find:
   *  the list has all there are, or nobody is signed in. A commit on the list
   *  may have older runs too. */
  searches(hash: string): string | null {
    const { data } = this;
    if (data?.state !== 'ready' || !data.hasMore || data.login || isUncommittedRow(hash)) return null;
    return data.remote;
  }

  /** The host's answer. */
  receive(data: PipelinesData): void {
    if (this.data && this.data.remote !== data.remote) this.commits.clear();
    if (data.state === 'ready') this.commits.learn(data.runs);
    this.data = data;
    this.opening = false;
  }

  /** The runs of commits that `commits` asked for. */
  receiveFound(remote: string, hashes: readonly string[], runs: readonly PipelineRun[] | null): void {
    if (this.data?.remote === remote) this.commits.receive(hashes, runs);
  }

  /** Show a run of the commit: the one its icon stands for, unless told. */
  open(hash: string, run: PipelineRun | undefined = currentRuns(this.runsOf(hash))[0]): void {
    this.selectedRunId = run?.id ?? null;
    this.pickedAttempt = null;
    // The list is to show it.
    if (run && this.filter.apply([run], runTitle).length === 0) this.filter.reset();
    if (run && !this.byHash.get(hash)?.includes(run)) {
      this.opening = true;
      getVsCodeApi().postMessage({ type: 'getPipelines', payload: { hash } });
    }
    uiStore.viewMode = 'pipelines';
  }

  /** Run a pipeline or a job of it again, or cancel it. */
  change(message: Change): void {
    this.changing = message.type;
    getVsCodeApi().postMessage(message);
  }

  /** The host is done with a request of that type; without one, it can't say
   *  which was interrupted. */
  settled(type: string | undefined): void {
    if (type === undefined || this.changing === type) this.changing = null;
    if (type === undefined || type === 'getPipelines') this.opening = false;
  }

  /** Forget the repo left behind. */
  clear(): void {
    this.data = null;
    this.selectedRunId = null;
    this.changing = null;
    this.opening = false;
    this.pickedJob = null;
    this.pickedAttempt = null;
    this.filter.reset();
    this.search.clear();
    this.commits.clear();
  }
}

export const pipelineStore = new PipelineStore();
