import { SvelteMap } from 'svelte/reactivity';
import { isActive } from '../../../../src/pipelines/status';
import type { PipelineRun } from '../../../../src/pipelines/types';
import { AskInView } from '../ask-in-view.svelte';
import { getVsCodeApi } from '../vscode-api';

/** The runs of commits the list of runs doesn't go back to, read for the graph's
 *  rows as they come into view and kept until another remote is shown. */
export class CommitRuns {
  private readonly found = new SvelteMap<string, readonly PipelineRun[]>();
  private remote = '';
  private readonly asks = new AskInView(hashes => {
    getVsCodeApi().postMessage({ type: 'getCommitPipelines', payload: { remote: this.remote, hashes } });
  });

  /** Changes when rows are to ask again. */
  get round(): number {
    return this.asks.round;
  }

  of(hash: string): readonly PipelineRun[] | undefined {
    return this.found.get(hash);
  }

  /** Ask for a commit's runs, unless that was done. Returns how to say that
   *  its row is gone. */
  want(remote: string, hash: string): () => void {
    this.remote = remote;
    return this.asks.want(hash);
  }

  receive(hashes: readonly string[], runs: readonly PipelineRun[] | null): void {
    if (!runs) {
      this.asks.stop();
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
    this.asks.again(hash => {
      const runs = this.found.get(hash);
      return !runs?.length || runs.some(run => isActive(run.state));
    });
  }

  clear(): void {
    this.asks.clear();
    this.found.clear();
  }
}
