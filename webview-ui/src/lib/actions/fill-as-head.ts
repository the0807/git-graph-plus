import { motionOff } from '../motion.svelte';

const FILL = 'motion-fill';
const DRAIN = 'motion-drain';

/** A ref badge fills with its color from the icon's block as its branch is
 *  checked out, and empties back to it as another one is (styles/motion.css).
 *  Not when it first shows. */
export function fillAsHead(badge: HTMLElement, isHead: boolean) {
  let last = isHead;
  const done = (e: AnimationEvent) => { if (e.target === badge) badge.classList.remove(FILL, DRAIN); };
  badge.addEventListener('animationend', done);
  return {
    update(next: boolean) {
      if (next === last) return;
      last = next;
      badge.classList.remove(FILL, DRAIN);
      if (motionOff()) return;
      badge.style.setProperty('--badge-mark-width', `${badge.querySelector<HTMLElement>('.badge-mark')?.offsetWidth ?? 0}px`);
      badge.classList.add(next ? FILL : DRAIN);
    },
    destroy() { badge.removeEventListener('animationend', done); },
  };
}
