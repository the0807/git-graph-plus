import { untrack } from 'svelte';
import { motionOff } from '../motion.svelte';
import { MORPH_TIMING } from './graph-morph';

interface MovingList {
  /** What scrolls, with the rows in it as `role="option"`; none while there is no list. */
  pane: () => Element | null | undefined;
  /** What names each row, from the top; only ever replaced. */
  ids: () => readonly string[];
  /** What the rows come from. They move only when this is replaced. */
  source: () => unknown;
}

/**
 * Rows that new ones push down slide there, and the new ones come up in the
 * place they made. Not when a filter or a search changes the rows: that would
 * move them with every letter. Call it while the component of the list is set
 * up, so that the old places are read before the page changes.
 */
export function followArrivals({ pane, ids, source }: MovingList): void {
  let seen = untrack(source);
  let shown: readonly string[] = [];
  let before: Map<string, number> | null = null;

  const rowsOf = (el: Element) => [...el.querySelectorAll<HTMLElement>('[role="option"]')];

  $effect.pre(() => {
    void ids();
    const now = source();
    if (now === seen) return;
    seen = now;
    const el = untrack(pane);
    // Scrolled down, the rows in view are to stay where they are.
    if (!el || el.scrollTop > 0 || untrack(motionOff)) return;
    before = new Map(rowsOf(el).map((row, i) => [shown[i], row.offsetTop]));
  });
  $effect(() => {
    shown = ids();
    void source();
    const [el, was] = [untrack(pane), before];
    before = null;
    if (!el || !was) return;
    const rows = rowsOf(el).map((row, i) => ({ row, from: was.get(shown[i]), to: row.offsetTop }));
    // The rows after it were added at the end, by loading more. None is left of
    // another repository's or remote's.
    const lastKept = rows.findLastIndex(({ from }) => from !== undefined);
    for (const { row, from, to } of rows.slice(0, lastKept + 1)) {
      if (Math.min(from ?? to, to) > el.clientHeight) continue;
      if (from === undefined) row.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], MORPH_TIMING);
      else if (from !== to) row.animate([{ translate: `0 ${from - to}px` }, { translate: '0 0' }], MORPH_TIMING);
    }
  });
}
