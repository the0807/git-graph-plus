import { motionOff } from '../motion.svelte';

/** What the element shows fades in when `value`, which chooses it, changes, as
 *  `.motion-content` does (styles/motion.css). Not when it first shows, nor when
 *  its content changes for another reason. A fade still running goes on, or
 *  stepping quickly through commits would keep the content hidden. */
export function fadeOnChange(node: HTMLElement, value: unknown) {
  let last = value;
  let fade: Animation | null = null;
  return {
    update(next: unknown) {
      if (next === last) return;
      last = next;
      if (motionOff() || fade?.playState === 'running') return;
      fade = node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    },
  };
}
