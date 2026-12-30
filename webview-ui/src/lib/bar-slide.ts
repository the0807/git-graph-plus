import { cubicOut } from 'svelte/easing';
import { motionOff } from './motion.svelte';

/** For `transition:`: a control that comes into a bar or leaves it. It takes its
 *  room, and the gap beside it, little by little, and pushes the others aside. */
export function barSlide(node: HTMLElement) {
  const px = (value: string): number => parseFloat(value) || 0;
  const own = getComputedStyle(node);
  const width = px(own.width);
  // What is left at no width: its border, and the gap of the bar.
  const rest = px(own.borderLeftWidth) + px(own.borderRightWidth) + px(getComputedStyle(node.parentElement ?? node).columnGap);
  return {
    duration: motionOff() ? 0 : 150,
    easing: cubicOut,
    css: (t: number) => `width: ${width * t}px; margin-inline-start: ${rest * (t - 1)}px; opacity: ${t}; overflow: hidden`,
  };
}
