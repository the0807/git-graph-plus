import { PointerDrag } from './pointer-drag';
import type { RebasePlan } from './rebase-plan.svelte';

/** Where the dragged row goes with the pointer at a point: past every row whose
 *  middle the pointer has passed. Not to the row under it: next to a taller one
 *  the pointer would be over that again once the two have swapped, and they
 *  would go back and forth. By the rows' places, as they may still be sliding
 *  there (reorder-motion.svelte.ts). */
function placeAt(list: HTMLElement, x: number, y: number, dragged: number): number {
  const { left, right, top, bottom } = list.getBoundingClientRect();
  if (x < left || x >= right || y < top || y >= bottom) return dragged;
  // The list is positioned, so its rows' offsets are from its own edge.
  const at = y - top - list.clientTop + list.scrollTop;
  const middles = [...list.querySelectorAll<HTMLElement>('[data-todo-index]')].map(row => row.offsetTop + row.offsetHeight / 2);
  const above = middles.findIndex((middle, i) => i < dragged && at < middle);
  return above >= 0 ? above : Math.max(dragged, middles.findLastIndex((middle, i) => i > dragged && at > middle));
}

/**
 * Reorder the rows of an interactive rebase by dragging them: the list changes
 * as the pointer passes the middle of another row. A row carries its place in
 * `data-todo-index`.
 */
export class RebaseRowDrag {
  private pressed = 0;
  private readonly drag: PointerDrag;

  constructor(plan: RebasePlan, list: () => HTMLElement | null | undefined) {
    this.drag = new PointerDrag({
      scrollContainer: list,
      onStart: () => plan.dragStart(this.pressed),
      onMove: ({ x, y }) => {
        const el = list();
        if (el && plan.dragIndex !== null) plan.dragOver(placeAt(el, x, y, plan.dragIndex));
      },
      onEnd: () => plan.dragEnd(),
    });
  }

  /** pointerdown on a row: arm a drag that starts once it moves. */
  pointerDown = (e: PointerEvent, index: number): void => {
    // In a message box it selects text.
    if ((e.target as Element).closest('textarea')) return;
    if (this.drag.arm(e, e.currentTarget as HTMLElement)) this.pressed = index;
  };

  /** Cancel any drag in progress (also on teardown). */
  end = (): void => this.drag.end();
}
