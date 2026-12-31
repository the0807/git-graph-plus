import { motionOff } from './motion.svelte';

const TIMING = { duration: 150, easing: 'ease-out' } as const;

/** Call before something in a row takes room or gives it back: what stays then
 *  slides from its old place to the new one, and what got wider is uncovered at
 *  the same pace, or what is beside it would lie on it until it has moved. */
export function slideBeside(row: HTMLElement): void {
  if (motionOff()) return;
  const before = new Map([...row.children].map(el => [el, el.getBoundingClientRect()]));
  // Before the next paint, when the row is laid out for good: its badges are
  // measured and folded in more than one step.
  requestAnimationFrame(() => {
    // All read first: an animation started in between would have the row laid out again.
    const moves = [...row.children].flatMap(el => {
      const from = before.get(el);
      if (!from) return [];
      const to = el.getBoundingClientRect();
      return [{ el, by: from.left - to.left, wider: to.width - from.width, corners: getComputedStyle(el).borderRadius || '0px' }];
    });
    for (const { el, by, wider, corners } of moves) {
      if (Math.abs(by) >= 1) el.animate([{ translate: `${by}px 0` }, { translate: '0 0' }], TIMING);
      if (wider >= 1) el.animate([wider, 0].map(hidden => ({ clipPath: `inset(0 ${hidden}px 0 0 round ${corners})` })), TIMING);
    }
  });
}
