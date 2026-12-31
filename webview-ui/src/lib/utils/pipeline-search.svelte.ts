import { latestFirst } from '../../../../src/pipelines/run-list';
import type { PipelineProblem, PipelineRun, RunsFilter } from '../../../../src/pipelines/types';
import { requestFromHost, type HostRequest } from './host-request';

/** Several values are often picked one after another. */
const DELAY_MS = 300;
// Longer than the host's own limits, which cover several requests.
const TIMEOUT_MS = 120_000;

/** Runs that match the filters from among all the remote has: the list has only
 *  the latest ones of any kind. */
export class PipelineSearch {
  /** What the last answer had; those of the filter before stay until then. */
  runs = $state.raw<readonly PipelineRun[]>([]);
  hasMore = $state(false);
  loading = $state(false);
  problem = $state.raw<PipelineProblem | null>(null);

  /** All found for this remote, also by other filters: one of them may be open. */
  private known = $state.raw<ReadonlyMap<string, PipelineRun>>(new Map());
  private asked: { remote: string; filter: RunsFilter } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private request: HostRequest<unknown> | null = null;

  /** Look for them, unless that was done: the view is back with the same filter. */
  start(remote: string, filter: RunsFilter): void {
    if (!this.problem && JSON.stringify(this.asked) === JSON.stringify({ remote, filter })) return;
    this.cancel();
    this.asked = { remote, filter };
    this.loading = true;
    this.hasMore = false;
    this.problem = null;
    this.timer = setTimeout(() => this.ask(false), DELAY_MS);
  }

  /** Go further back; after a failure, try that again. */
  more(): void {
    this.cancel();
    this.ask(true);
  }

  /** No filter that needs it. */
  stop(): void {
    this.cancel();
    this.asked = null;
    this.runs = [];
    this.hasMore = this.loading = false;
    this.problem = null;
  }

  /** Forget the repository or remote left behind. */
  clear(): void {
    this.stop();
    this.known = new Map();
  }

  private cancel(): void {
    clearTimeout(this.timer);
    this.request?.cancel();
    this.request = null;
  }

  get(id: string | null): PipelineRun | undefined {
    return id === null ? undefined : this.known.get(id);
  }

  /** The list, which is asked for again and again, has newer news of some. */
  learn(listed: readonly PipelineRun[]): void {
    const news = new Map(listed.filter(run => this.known.has(run.id)).map(run => [run.id, run]));
    if (news.size === 0) return;
    this.known = new Map([...this.known, ...news]);
    this.runs = this.runs.map(run => news.get(run.id) ?? run);
  }

  /** The list with what was found beside it. */
  with(listed: readonly PipelineRun[]): readonly PipelineRun[] {
    if (this.runs.length === 0) return listed;
    const ids = new Set(listed.map(run => run.id));
    return [...listed, ...this.runs.filter(run => !ids.has(run.id))].sort(latestFirst);
  }

  private ask(more: boolean): void {
    const { asked } = this;
    if (!asked) return;
    this.loading = true;
    this.problem = null;
    const request = requestFromHost('foundPipelines', requestId => ({ type: 'findPipelines', payload: { requestId, ...asked, more } }), TIMEOUT_MS);
    this.request = request;
    request.promise.then(({ runs, hasMore, failed }) => {
      this.loading = false;
      if (failed) {
        this.problem = failed;
        return;
      }
      this.runs = runs;
      this.hasMore = hasMore;
      this.known = new Map([...this.known, ...runs.map(run => [run.id, run] as const)]);
    }, () => {
      // No answer in time, as from a host out of reach.
      this.loading = false;
      this.problem = { kind: 'offline' };
    });
  }
}
