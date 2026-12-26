import { cubicOut } from 'svelte/easing';
import { slide } from 'svelte/transition';
import { motionOff } from './motion.svelte';

/** More than this is laid out again on every frame too slowly. */
const MAX_ELEMENTS = 3000;

/** For `transition:`: what a folded row holds opens below it and closes. With
 *  `on`, only while that says so, as when the user folded it. */
export function foldSlide(node: Element, { on = () => true }: { on?: () => boolean } = {}) {
  const still = motionOff() || !on() || node.getElementsByTagName('*').length > MAX_ELEMENTS;
  return slide(node, { duration: still ? 0 : 150, easing: cubicOut });
}
