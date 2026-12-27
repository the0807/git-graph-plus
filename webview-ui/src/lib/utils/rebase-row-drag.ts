import { PointerDrag } from './pointer-drag';
import type { RebasePlan } from './rebase-plan.svelte';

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
        const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-todo-index]');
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
