import { motionOff } from '../motion.svelte';
import { afterTick } from '../utils/surface';

const FILL = 'motion-fill';
const DRAIN = 'motion-drain';

/** A ref badge fills with its color from the icon's block to the right as its
 *  branch is checked out, and empties back to it as another one is
 *  (styles/motion.css). Not when it first shows. */
export function fillAsHead(badge: HTMLElement, isHead: boolean) {
  let last = isHead;
  const done = (e: AnimationEvent) => { if (e.target === badge) badge.classList.remove(FILL, DRAIN); };
  badge.addEventListener('animationend', done);
  const start = (toHead: boolean) => {
    const [mark, name] = ['.badge-mark', '.ref-name'].map(part => badge.querySelector<HTMLElement>(part));
    // From the badge's outer edge: its border fills too.
    const border = badge.clientLeft;
    badge.style.setProperty('--badge-mark-width', `${border + (mark?.offsetWidth ?? 0)}px`);
    badge.style.setProperty('--badge-name-left', `${border + (name?.offsetLeft ?? 0)}px`);
    badge.style.setProperty('--badge-width', `${badge.offsetWidth}px`);
    badge.classList.add(toHead ? FILL : DRAIN);
  };
  return {
    update(next: boolean) {
      if (next === last) return;
      last = next;
      badge.classList.remove(FILL, DRAIN);
      if (motionOff()) return;
      // Measured in its new look, before that is painted.
      afterTick(() => { if (next === last) start(next); });
    },
    destroy() { badge.removeEventListener('animationend', done); },
  };
}
