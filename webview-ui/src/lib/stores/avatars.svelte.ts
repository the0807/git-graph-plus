import { SvelteMap } from 'svelte/reactivity';
import { getVsCodeApi } from '../vscode-api';

import type { AvatarMode } from '../types';

export type { AvatarMode };

/** 1x1 transparent GIF shown while an avatar is pending or unavailable, so the
 *  layout stays stable and no broken-image icon flashes. */
const TRANSPARENT_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

/**
 * Avatars are fetched and cached by the extension host (see `AvatarCache`),
 * not by this webview. That keeps the renderer from opening a fresh connection
 * to gravatar.com on every render/scroll/window — the socket exhaustion in
 * issue #38.
 *
 * One image per person (fetched at a fixed size and scaled down by CSS), so
 * every avatar slot shares the same cache entry.
 *
 * `url(email)` is meant to be read directly in markup: it returns the
 * cached data URI (reactively, via SvelteMap) and, on the first read for a
 * given key, asks the extension to resolve it. While pending or unavailable it
 * returns a transparent pixel so callers can use it as a drop-in `src`.
 */
class AvatarStore {
  // key -> data URI; '' means resolved-but-unavailable (failed fetch).
  private cache = new SvelteMap<string, string>();
  private requested = new Set<string>();
  /** Emails asked for during the current render pass, sent as one request. */
  private queue: string[] = [];

  /** Mirrors `gitGraphPlus.avatars`. Avatars are cached per mode: switching
   *  drops what was resolved under the old one, so they are requested again. */
  mode = $state<AvatarMode>('online');

  /** False when the setting is `off`: no avatar is requested, `url()` hands
   *  back the transparent pixel, and callers show names only. */
  get enabled(): boolean {
    return this.mode !== 'off';
  }

  setMode(mode: AvatarMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.cache.clear();
    this.requested.clear();
    this.queue = [];
  }

  private key(email: string): string {
    return email.trim().toLowerCase();
  }

  url(email: string): string {
    if (!this.enabled) return TRANSPARENT_PIXEL;
    const key = this.key(email);
    const hit = this.cache.get(key);
    if (hit === undefined && !this.requested.has(key)) {
      this.requested.add(key);
      // A render reads many avatars in one pass: flush them as one request
      // once it finishes, instead of a message per person.
      if (this.queue.length === 0) queueMicrotask(() => this.flush());
      this.queue.push(email);
    }
    return hit || TRANSPARENT_PIXEL;
  }

  /** Whether `url(email)` is a picture and not the transparent pixel. Given to
   *  `fadeOnChange`, it fades in one that comes later, but none that was known
   *  when its element was drawn or came to show another person. */
  has(email: string): boolean {
    return this.enabled && !!this.cache.get(this.key(email));
  }

  private flush(): void {
    const emails = this.queue;
    this.queue = [];
    if (emails.length > 0) getVsCodeApi().postMessage({ type: 'getAvatars', payload: { emails } });
  }

  /** `mode` is the one the extension resolved the avatar in. A reply that
   *  doesn't match is stale (resolved before a mode switch) and is dropped;
   *  the switch already cleared the key, so it gets requested again. */
  receive(email: string, dataUri: string | null, mode: AvatarMode = this.mode): void {
    if (mode !== this.mode) return;
    this.cache.set(this.key(email), dataUri ?? '');
  }
}

export const avatarStore = new AvatarStore();
