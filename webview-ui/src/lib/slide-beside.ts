import { motionOff } from './motion.svelte';

/** Call before something in a row takes room or gives it back: what stays then
 *  slides from its old place to the new one. */
export function slideBeside(row: HTMLElement): void {
  if (motionOff()) return;
  const before = new Map([...row.children].map(el => [el, el.getBoundingClientRect().left]));
  // Before the next paint, when the row is laid out for good: its badges are
  // measured and folded in more than one step.
  requestAnimationFrame(() => {
    for (const el of row.children) {
      const from = before.get(el);
      const by = from === undefined ? 0 : from - el.getBoundingClientRect().left;
      if (Math.abs(by) >= 1) el.animate([{ translate: `${by}px 0` }, { translate: '0 0' }], { duration: 150, easing: 'ease-out' });
    }
  });
}
