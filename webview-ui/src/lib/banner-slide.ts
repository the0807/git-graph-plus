import { slide } from 'svelte/transition';
import { motionOff } from './motion.svelte';

/** Banners slide in and out, unless motion is off. */
export function bannerSlide(node: Element) {
  return slide(node, { duration: motionOff() ? 0 : 150 });
}
