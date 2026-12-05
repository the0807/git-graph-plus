import { SvelteMap } from 'svelte/reactivity';
import { getVsCodeApi } from '../vscode-api';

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

  /** Mirrors `gitGraphPlus.showAvatars`; when false no avatar is requested
   *  and `url()` hands back the transparent pixel for every key. */
  enabled = $state(true);

  setEnabled(value: boolean): void {
    this.enabled = value;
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
      getVsCodeApi().postMessage({ type: 'getAvatar', payload: { email } });
    }
    return hit || TRANSPARENT_PIXEL;
  }

  receive(email: string, dataUri: string | null): void {
    this.cache.set(this.key(email), dataUri ?? '');
  }
}

export const avatarStore = new AvatarStore();
