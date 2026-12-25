import { SvelteMap } from 'svelte/reactivity';
import { isActive } from '../../../../src/pipelines/status';
import type { PipelineRun } from '../../../../src/pipelines/types';
import { getVsCodeApi } from '../vscode-api';

/** Ask once scrolling pauses this long, for what is on screen then. */
const PAUSE_MS = 300;
/** The host takes no more at once. */
const MAX_ASKED = 100;

/** The runs of commits the list of runs doesn't go back to, read for the graph's
 *  rows as they come into view and kept until another remote is shown. */
export class CommitRuns {
  private readonly found = new SvelteMap<string, readonly PipelineRun[]>();
  private readonly asked = new Set<string>();
  private readonly queue = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** After a failure the next one is likely to fail too. */
  private stopped = false;
  /** Changes when rows are to ask again. */
  round = $state(0);

  of(hash: string): readonly PipelineRun[] | undefined {
    return this.found.get(hash);
  }

  /** Ask for a commit's runs, unless that was done. Returns how to say that
   *  its row is gone. */
  want(remote: string, hash: string): () => void {
    if (this.stopped || this.asked.has(hash)) return () => {};
    this.queue.add(hash);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.ask(remote), PAUSE_MS);
    return () => { this.queue.delete(hash); };
  }

  private ask(remote: string): void {
    const hashes = [...this.queue];
    this.queue.clear();
    if (hashes.length === 0) return;
    for (const hash of hashes) this.asked.add(hash);
    for (let from = 0; from < hashes.length; from += MAX_ASKED) {
      getVsCodeApi().postMessage({ type: 'getCommitPipelines', payload: { remote, hashes: hashes.slice(from, from + MAX_ASKED) } });
    }
  }

  receive(hashes: readonly string[], runs: readonly PipelineRun[] | null): void {
    if (!runs) {
      this.stopped = true;
      return;
    }
    const byHash = new Map<string, PipelineRun[]>(hashes.map(hash => [hash, []]));
    for (const run of runs) byHash.get(run.hash)?.push(run);
    for (const [hash, own] of byHash) this.found.set(hash, own);
  }

  /** What the list of runs says now of the commits here, which it may not go
   *  back to later. */
  learn(listed: readonly PipelineRun[]): void {
    for (const run of listed) {
      const runs = this.found.get(run.hash);
      const known = runs?.find(other => other.id === run.id);
      if (!runs || (known?.state === run.state && known.startedAt === run.startedAt)) continue;
      this.found.set(run.hash, [run, ...runs.filter(other => other !== known)]);
    }
  }

  /** On a refresh: ask again for what failed or was never answered, what was
   *  still running and commits without runs, which may have been pushed since. */
  retry(): void {
    this.stopped = false;
    for (const hash of this.asked) {
      const runs = this.found.get(hash);
      if (!runs?.length || runs.some(run => isActive(run.state))) this.asked.delete(hash);
    }
    this.round++;
  }

  clear(): void {
    clearTimeout(this.timer);
    this.queue.clear();
    this.asked.clear();
    this.found.clear();
    this.stopped = false;
    this.round++;
  }
}
