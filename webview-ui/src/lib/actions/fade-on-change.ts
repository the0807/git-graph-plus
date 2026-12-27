import { motionOff } from '../motion.svelte';

/** What the element shows fades in when `value`, which chooses it, changes, as
 *  `.motion-content` does (styles/motion.css). Not when it first shows, nor when
 *  its content changes for another reason. */
export function fadeOnChange(node: HTMLElement, value: unknown) {
  let last = value;
  return {
    update(next: unknown) {
      if (next === last) return;
      last = next;
      if (!motionOff()) node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    },
  };
}
