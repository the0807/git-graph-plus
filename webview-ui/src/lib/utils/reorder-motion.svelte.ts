import { untrack } from 'svelte';
import { motionOff } from '../motion.svelte';

/** As --motion-fold (styles/motion.css): short, to keep up with a drag. */
const TIMING: KeyframeAnimationOptions = { duration: 150, easing: 'ease-out' };

interface ReorderedList {
  /** What scrolls, with the rows as its children, kept by a key. */
  list: () => HTMLElement | null | undefined;
  /** What names each row, from the top. */
  ids: () => readonly string[];
  /** A row that goes to its new place at once: the one being dragged, whose
   *  copy is under the pointer. */
  still: () => string | null;
}

/**
 * Rows slide to their new places when the order changes, and go on from where
 * they are when it changes again on the way. Not for other changes, such as a
 * row that grew. Call it while the component of the list is set up, so that the
 * old places are read before the page changes.
 */
export function followReorder({ list, ids, still }: ReorderedList): void {
  let order = '';
  let before: Map<Element, number> | null = null;
  let running: Animation[] = [];

  /** Where each row is seen in the list, also halfway through a slide. */
  const placesIn = (el: HTMLElement) => {
    const origin = el.getBoundingClientRect().top - el.scrollTop;
    return new Map([...el.children].map(row => [row, row.getBoundingClientRect().top - origin]));
  };

  $effect.pre(() => {
    const now = ids().join(' ');
    if (now === order) return;
    order = now;
    const el = untrack(list);
    if (el && !untrack(motionOff)) before = placesIn(el);
  });
  $effect(() => {
    const names = ids();
    const [el, was] = [untrack(list), before];
    before = null;
    if (!el || !was) return;
    for (const animation of running) animation.cancel();
    running = [];
    el.style.overflowY = '';
    const fits = el.scrollHeight <= el.clientHeight;
    const at = names.indexOf(untrack(still) ?? '');
    [...placesIn(el)].forEach(([row, to], i) => {
      const from = was.get(row);
      if (i === at || from === undefined || from === to) return;
      running.push(row.animate([{ translate: `0 ${from - to}px` }, { translate: '0 0' }], TIMING));
    });
    // A row on its way up from below the end must not bring a scrollbar.
    if (running.length > 0 && fits) {
      el.style.overflowY = 'hidden';
      running[0].onfinish = () => { el.style.overflowY = ''; };
    }
  });
}
