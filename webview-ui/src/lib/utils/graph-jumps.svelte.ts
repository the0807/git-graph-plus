import { untrack } from 'svelte';
import { commitStore } from '../stores/commits.svelte';
import { rowFlashStore } from '../stores/row-effects.svelte';
import type { GraphKeyboard } from './graph-keyboard.svelte';
import type { GraphScroll } from './graph-scroll.svelte';

interface GraphJumpOptions {
  scroll: GraphScroll;
  keyboard: GraphKeyboard;
  /** The row of a commit in the graph as drawn. */
  position: (hash: string) => number | undefined;
  /** The current search result. */
  searchHash: () => string | null;
  /** A row to scroll into view without the search highlight (Show in Graph). */
  reveal: () => { hash: string; nonce: number } | null;
  headJumpNonce: () => number;
  onHeadOffscreenChange: (offscreen: boolean) => void;
}

/** Scrolls the graph to what the rest of the page asks for: a search result, a
 *  revealed commit, HEAD. Only HEAD's row flashes: a revealed commit is selected
 *  and a search result has its own mark. Call while the graph component is set up. */
export function followGraphJumps(options: GraphJumpOptions): void {
  const { scroll, keyboard } = options;

  // Scroll to search result when navigating
  $effect(() => {
    const hash = options.searchHash();
    if (hash && scroll.container) {
      keyboard.endJumps();
      scroll.scrollIntoView(hash, 'center');
    }
  });

  // Scroll to a revealed commit (Show in Graph / sidebar stash). Keyed on the
  // nonce so repeating the same reveal re-scrolls; the positions are read so a
  // reveal that lands with a new (pinned) commit set scrolls once rows exist.
  let lastRevealNonce = 0;
  $effect(() => {
    const req = options.reveal();
    // Re-run on resize so a reveal that arrived while hidden still lands.
    void scroll.height;
    if (!req || !scroll.container || req.nonce === lastRevealNonce) return;
    if (options.position(req.hash) === undefined || !scroll.center(req.hash)) return;
    lastRevealNonce = req.nonce;
    keyboard.endJumps();
  });

  // HEAD's row index, recomputed only when the commit set or HEAD changes - not
  // on every scroll - so the offscreen check below stays O(1) per scroll frame
  // instead of re-scanning the commits each time it updates.
  const headRowIndex = $derived.by(() => {
    const headHash = commitStore.headHash;
    return headHash ? options.position(headHash) ?? -1 : -1;
  });

  // Tell the toolbar's "jump to HEAD" button whether HEAD is currently off-screen,
  // so it emphasizes itself only when scrolling is actually needed. Recomputed on
  // scroll (scroll.top), resize (scroll.height) and data changes (headRowIndex).
  // Guarded so we only notify the parent when the boolean actually flips.
  let lastHeadOffscreen: boolean | null = null;
  $effect(() => {
    const offscreen = scroll.isOffscreen(headRowIndex);
    if (offscreen !== lastHeadOffscreen) {
      lastHeadOffscreen = offscreen;
      options.onHeadOffscreenChange(offscreen);
    }
  });

  // Scroll HEAD into view (centered) when the toolbar button is clicked. The nonce
  // (not the hash) drives this so repeated clicks re-scroll even when HEAD hasn't
  // changed. The initial value (0) is skipped so opening the graph never jumps.
  let lastHeadJumpNonce = 0;
  $effect(() => {
    if (options.headJumpNonce() !== lastHeadJumpNonce) {
      lastHeadJumpNonce = options.headJumpNonce();
      const headHash = commitStore.headHash;
      if (headHash) {
        scroll.scrollIntoView(headHash, 'center');
        untrack(() => rowFlashStore.show([headHash]));
      }
    }
  });
}
