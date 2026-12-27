import { PointerDrag } from './pointer-drag';
import type { RebasePlan } from './rebase-plan.svelte';

/** The row whose place in the list is at a point. Not by what is seen there: a
 *  row still sliding to its place (reorder-motion.svelte.ts) would be taken for
 *  the one to swap with, and the two would go back and forth. */
function rowAt(list: HTMLElement, x: number, y: number): HTMLElement | undefined {
  const { left, right, top, bottom } = list.getBoundingClientRect();
  if (x < left || x >= right || y < top || y >= bottom) return undefined;
  // The list is positioned, so its rows' offsets are from its own edge.
  const place = y - top - list.clientTop + list.scrollTop;
  return [...list.querySelectorAll<HTMLElement>('[data-todo-index]')]
    .find(row => place >= row.offsetTop && place < row.offsetTop + row.offsetHeight);
}

/**
 * Reorder the rows of an interactive rebase by dragging them: the list changes
 * as the pointer comes over another row. A row carries its place in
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
        const row = el && rowAt(el, x, y);
        if (row) plan.dragOver(Number(row.dataset.todoIndex));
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
