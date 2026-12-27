import { suppressTooltips } from '../actions/tooltip';
import { autoScrollStep, exceedsDragThreshold } from './dragDrop';

interface Point { x: number; y: number }

interface PointerDragOptions {
  /** Held near the top or bottom edge of this, a drag scrolls it. */
  scrollContainer: () => HTMLElement | null | undefined;
  /** The pointer moved past the threshold: a drag, not a click. */
  onStart: () => void;
  /** Also after the drag scrolled, which moves what is under the pointer. */
  onMove: (at: Point) => void;
  /** Dropped at a point of the viewport, or null for a drag that was cancelled. */
  onEnd: (dropped: Point | null) => void;
}

/**
 * Drag an element with the pointer rather than native HTML5 drag-and-drop:
 * during a native drag the system draws the pointer, whatever `cursor` says,
 * and Chromium swallows wheel events. The ghost is a clone of the element on
 * <body> (`.drag-ghost`), so it survives the element going away.
 */
export class PointerDrag {
  private pending: { el: HTMLElement; at: Point } | null = null;
  private active = false;
  private ghost: HTMLElement | null = null;
  private ghostOffset: Point = { x: 0, y: 0 };
  private lastPoint: Point = { x: 0, y: 0 };
  private autoScrollRaf: number | null = null;
  private releaseTooltips: (() => void) | null = null;

  constructor(private readonly options: PointerDragOptions) {}

  /** Where the pointer is. */
  get point(): Point { return this.lastPoint; }

  /** pointerdown on `el`: arm a drag that starts once the pointer moves.
   *  Returns whether it did: a press with another button or a modifier doesn't. */
  arm(e: PointerEvent, el: HTMLElement): boolean {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return false;
    this.end();
    this.pending = { el, at: { x: e.clientX, y: e.clientY } };
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.end);
    window.addEventListener('keydown', this.onKey, true);
    // Released outside the webview (over the editor or VS Code's sidebar), the
    // pointerup never comes here; the window losing focus ends the drag
    // instead of leaving the ghost and the edge auto-scroll running.
    window.addEventListener('blur', this.end);
    return true;
  }

  /** Cancel any drag in progress (also on teardown). */
  end = (): void => { this.finish(null); };

  private finish(dropped: Point | null): void {
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.end);
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('blur', this.end);
    if (this.autoScrollRaf !== null) cancelAnimationFrame(this.autoScrollRaf);
    this.autoScrollRaf = null;
    this.ghost?.remove();
    this.ghost = null;
    this.releaseTooltips?.();
    this.releaseTooltips = null;
    this.pending = null;
    if (!this.active) return;
    this.active = false;
    document.body.classList.remove('pointer-dragging');
    this.options.onEnd(dropped);
  }

  private onMove = (e: PointerEvent): void => {
    this.lastPoint = { x: e.clientX, y: e.clientY };
    if (!this.active) {
      const p = this.pending;
      if (!p || !exceedsDragThreshold(p.at.x, p.at.y, e.clientX, e.clientY)) return;
      this.start(p);
    }
    this.positionGhost();
    this.options.onMove(this.lastPoint);
  };

  private start({ el, at }: { el: HTMLElement; at: Point }): void {
    this.active = true;
    window.getSelection()?.removeAllRanges();
    const rect = el.getBoundingClientRect();
    this.ghostOffset = { x: at.x - rect.left, y: at.y - rect.top };
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.classList.add('drag-ghost');
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      position: 'fixed', left: '0', top: '0', margin: '0', width: `${rect.width}px`,
      pointerEvents: 'none', zIndex: '10000',
    });
    document.body.appendChild(ghost);
    this.ghost = ghost;
    this.releaseTooltips = suppressTooltips();
    document.body.classList.add('pointer-dragging');
    this.autoScrollRaf = requestAnimationFrame(this.autoScrollTick);
    this.options.onStart();
  }

  // So a distant target is reachable without the wheel.
  private autoScrollTick = (): void => {
    this.autoScrollRaf = null;
    const container = this.options.scrollContainer();
    if (!this.active || !container) return;
    const rect = container.getBoundingClientRect();
    const dy = autoScrollStep(this.lastPoint.y, rect.top, rect.bottom);
    const before = container.scrollTop;
    if (dy !== 0) container.scrollTop += dy;
    if (container.scrollTop !== before) this.options.onMove(this.lastPoint);
    this.autoScrollRaf = requestAnimationFrame(this.autoScrollTick);
  };

  private positionGhost(): void {
    if (!this.ghost) return;
    this.ghost.style.transform = `translate(${this.lastPoint.x - this.ghostOffset.x}px, ${this.lastPoint.y - this.ghostOffset.y}px)`;
  }

  private onUp = (e: PointerEvent): void => {
    if (this.active) {
      // The click that follows this pointerup must not select a row, press what
      // the drag began on, or dismiss a menu the drop opens.
      const swallow = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    }
    this.finish({ x: e.clientX, y: e.clientY });
  };

  private onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !this.active) return;
    e.preventDefault();
    e.stopPropagation();
    this.end();
  };
}
