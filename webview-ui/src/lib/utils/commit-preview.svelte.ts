import { avatarStore } from '../stores/avatars.svelte';
import { commitStore } from '../stores/commits.svelte';
import type { Commit } from '../types';
import { getVsCodeApi } from '../vscode-api';
import { LruCache } from './lru-cache';

const HOVER_DELAY_MS = 400;

/** The card shown while the pointer rests on a parent's hash. */
export class CommitPreview {
  /** The commit to show and where, once both are known. */
  shown = $state.raw<{ commit: Commit; x: number; y: number } | null>(null);
  // Bounded LRU so hover previews over many commits don't grow the cache without limit.
  private readonly cache = new LruCache<string, Commit>(100);
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The commit asked for, whose card waits for its data. */
  private waiting: { hash: string; x: number; y: number } | null = null;

  enter = (e: MouseEvent, hash: string): void => {
    this.stopWaiting();
    const at = { x: e.clientX, y: e.clientY };
    this.timer = setTimeout(() => {
      const commit = this.cache.get(hash) || commitStore.getCommit(hash);
      if (commit) {
        this.show(commit, at);
      } else {
        this.waiting = { hash, ...at };
        getVsCodeApi().postMessage({ type: 'getCommitData', payload: { hash } });
      }
    }, HOVER_DELAY_MS);
  };

  leave = (): void => {
    this.stopWaiting();
    this.shown = null;
  };

  receive(commit: Commit): void {
    this.cache.set(commit.hash, commit);
    // Warm the cached avatar (resolved by the extension host).
    avatarStore.url(commit.author.email);
    // Only show if still hovering and this is the right hash
    if (this.waiting?.hash === commit.hash) this.show(commit, this.waiting);
  }

  private show(commit: Commit, { x, y }: { x: number; y: number }): void {
    avatarStore.url(commit.author.email);
    this.waiting = null;
    this.shown = { commit, x, y };
  }

  private stopWaiting(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.waiting = null;
  }
}
