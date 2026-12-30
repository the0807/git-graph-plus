import { SvelteMap } from 'svelte/reactivity';
import type { PlacedRequest, PullRequestsData } from '../../../../src/pipelines/types';
import { AskInView } from '../ask-in-view.svelte';
import { getVsCodeApi } from '../vscode-api';

const branchKey = (remote: string, branch: string) => JSON.stringify([remote, branch]);

/** The pull requests of the active repo's branches. The host posts the open
 *  ones that changed last; the others, and those merged or closed, are asked for by
 *  branch as its badge comes into view. */
class PullRequestStore {
  private data = $state.raw<PullRequestsData | null>(null);
  private readonly open = $derived.by(() => {
    const open = new Map<string, PlacedRequest>();
    for (const request of this.data?.open ?? []) {
      const key = branchKey(request.remote, request.branch);
      // One that isn't a draft says more, and the one that changed last comes first.
      if (!open.has(key) || (open.get(key)!.state === 'draft' && request.state === 'open')) open.set(key, request);
    }
    return open;
  });
  /** What was found by branch. */
  private readonly found = new SvelteMap<string, readonly PlacedRequest[]>();
  /** Those no longer on the list, shown until it is known what became of them. */
  private readonly left = new SvelteMap<string, PlacedRequest>();
  /** By branch and its last commit: after a push it is asked again. */
  private readonly asks = new AskInView(keys => {
    const branches = keys.map(key => {
      const [remote, branch] = JSON.parse(key) as [string, string, string];
      return { remote, branch };
    });
    getVsCodeApi().postMessage({ type: 'getBranchRequests', payload: { branches } });
  });

  /** The request of a remote's branch, an open one first. `hash` is where
   *  the branch is: one with newer commits is no longer merged or closed. */
  of(remote: string, branch: string, hash: string): PlacedRequest | null {
    const key = branchKey(remote, branch);
    const found = this.found.get(key);
    return this.open.get(key) ?? found?.find(({ state }) => state === 'open') ?? found?.find(({ state }) => state === 'draft')
      ?? found?.find(request => request.state === 'merged' && request.hash === hash)
      ?? found?.find(request => request.state === 'closed' && request.hash === hash) ?? this.left.get(key) ?? null;
  }

  /** A badge of the branch is in view. Returns how to say that it is gone. */
  want(remote: string, branch: string, hash: string): () => void {
    void this.asks.round;
    if (!this.data?.searches || this.open.has(branchKey(remote, branch))) return () => {};
    return this.asks.want(JSON.stringify([remote, branch, hash]));
  }

  receive(data: PullRequestsData): void {
    const before = this.open;
    this.data = data;
    const gone = new Set([...before.keys()].filter(key => !this.open.has(key)));
    for (const key of this.left.keys()) if (this.open.has(key)) this.left.delete(key);
    if (gone.size === 0 || !data.searches) return;
    for (const key of gone) {
      this.left.set(key, before.get(key)!);
      this.found.delete(key);
    }
    this.askAgain(key => gone.has(key));
  }

  receiveFound(branches: readonly { remote: string; branch: string }[], requests: readonly PlacedRequest[] | null): void {
    // What is shown stays: nothing new is known.
    if (!requests) {
      this.asks.stop();
      return;
    }
    for (const { remote, branch } of branches) {
      const key = branchKey(remote, branch);
      this.found.set(key, requests.filter(request => request.remote === remote && request.branch === branch));
      this.left.delete(key);
    }
  }

  /** On a refresh: a merged one stays so, anything else may have changed. */
  retry(): void {
    this.askAgain(key => !this.found.get(key)?.some(({ state }) => state === 'merged'));
  }

  private askAgain(outdated: (branch: string) => boolean): void {
    this.asks.again(key => {
      const [remote, branch] = JSON.parse(key) as [string, string, string];
      return outdated(branchKey(remote, branch));
    });
  }

  /** Forget the repo left behind. */
  clear(): void {
    this.data = null;
    this.found.clear();
    this.left.clear();
    this.asks.clear();
  }
}

export const pullRequestStore = new PullRequestStore();
