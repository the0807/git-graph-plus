import { prefersReducedMotion } from 'svelte/motion';
import { slide } from 'svelte/transition';

/** Banners slide in and out, unless the OS asks for reduced motion. */
export function bannerSlide(node: Element) {
  return slide(node, { duration: prefersReducedMotion.current ? 0 : 150 });
}
