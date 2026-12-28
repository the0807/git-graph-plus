import { HOVER_DELAY_MS } from '../hover-delay';
import { avatarStore } from '../stores/avatars.svelte';
import { commitStore } from '../stores/commits.svelte';
import type { Commit } from '../types';
import { getVsCodeApi } from '../vscode-api';
import { LruCache } from './lru-cache';

/** The card shown while the pointer or the keyboard focus rests on a parent's hash. */
export class CommitPreview {
  /** The commit to show and where, once both are known. */
  shown = $state.raw<{ commit: Commit; at: DOMRect } | null>(null);
  // Bounded LRU so hover previews over many commits don't grow the cache without limit.
  private readonly cache = new LruCache<string, Commit>(100);
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The commit asked for, whose card waits for its data. */
  private waiting: { hash: string; link: Element } | null = null;

  enter = (e: Event, hash: string): void => {
    this.stopWaiting();
    const link = e.currentTarget as Element;
    this.timer = setTimeout(() => {
      const commit = this.cache.get(hash) || commitStore.getCommit(hash);
      if (commit) {
        this.show(commit, link);
      } else {
        this.waiting = { hash, link };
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
    if (this.waiting?.hash === commit.hash) this.show(commit, this.waiting.link);
  }

  private show(commit: Commit, link: Element): void {
    avatarStore.url(commit.author.email);
    this.waiting = null;
    this.shown = { commit, at: link.getBoundingClientRect() };
  }

  private stopWaiting(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.waiting = null;
  }
}
