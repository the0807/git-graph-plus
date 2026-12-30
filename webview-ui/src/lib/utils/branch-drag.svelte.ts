import { PointerDrag } from './pointer-drag';

interface BranchDragOptions {
  /** The scrolling graph: held near its top/bottom edge, a drag scrolls it. */
  scrollContainer: () => HTMLElement | undefined;
  /** A branch was dropped on another one, at viewport point (x, y). */
  onDrop: (source: string, target: string, x: number, y: number) => void;
  /** What the pointer is on during a drag, null once that ends. */
  onOver?: (el: Element | null) => void;
}

/**
 * Branch-label drag (drop one branch on another to rebase/merge). With the
 * pointer (PointerDrag), as a native drag would keep the wheel from scrolling
 * to an off-screen target and lose dragend when the virtualized source badge
 * unmounts.
 *
 * Drop targets are elements carrying `data-drop-branch="<name>"`.
 */
export class BranchDrag {
  /** The branch being dragged, once the pointer moved past the threshold. */
  source = $state<string | null>(null);
  /** The branch under the cursor that the source would drop on. */
  over = $state<string | null>(null);

  private pressed: string | null = null;
  private readonly drag: PointerDrag;

  constructor(private readonly options: BranchDragOptions) {
    this.drag = new PointerDrag({
      scrollContainer: options.scrollContainer,
      onStart: () => { this.source = this.pressed; },
      onMove: () => this.updateTarget(),
      onEnd: dropped => {
        const { source, over } = this;
        this.source = null;
        this.over = null;
        options.onOver?.(null);
        if (dropped && source && over) options.onDrop(source, over, dropped.x, dropped.y);
      },
    });
  }

  /** pointerdown on a branch label: arm a drag that starts once it moves. */
  pointerDown = (e: PointerEvent, name: string): void => {
    if (this.drag.arm(e, e.currentTarget as HTMLElement)) this.pressed = name;
  };

  /** Resolve the drop target from the point under the cursor. Also call it
   *  after a wheel scroll, which moves rows under a stationary cursor. */
  updateTarget = (): void => {
    if (!this.source) return;
    const { x, y } = this.drag.point;
    const at = document.elementFromPoint(x, y);
    this.options.onOver?.(at);
    const name = at?.closest<HTMLElement>('[data-drop-branch]')?.dataset.dropBranch ?? null;
    this.over = name && name !== this.source ? name : null;
  };

  /** Cancel any drag in progress (also on teardown). */
  end = (): void => this.drag.end();
}
