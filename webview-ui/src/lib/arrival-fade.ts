import { cubicOut } from 'svelte/easing';
import { fade } from 'svelte/transition';
import { motionOff } from './motion.svelte';

/** For `in:` on what an `{#if}` adds to a row once it is known, or for
 *  `transition:` where it takes no room and so holds nothing up. Unlike
 *  `.motion-content` it doesn't play when the row itself is new, or every icon
 *  known by then would fade in again as the graph scrolls. */
export function arrivalFade(node: Element) {
  return fade(node, { duration: motionOff() ? 0 : 200, easing: cubicOut });
}
