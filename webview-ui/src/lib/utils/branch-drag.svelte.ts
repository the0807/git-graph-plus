import { exceedsDragThreshold, autoScrollStep } from './dragDrop';

interface BranchDragOptions {
  /** The scrolling graph: held near its top/bottom edge, a drag scrolls it. */
  scrollContainer: () => HTMLElement | undefined;
  /** A branch was dropped on another one, at viewport point (x, y). */
  onDrop: (source: string, target: string, x: number, y: number) => void;
}

/**
 * Branch-label drag (drop one branch on another to rebase/merge). Pointer-based
 * rather than native HTML5 drag-and-drop: Chromium swallows wheel events during
 * a native drag, so the graph could not be scrolled to reach an off-screen
 * target, and the virtualized source badge unmounting mid-drag lost dragend.
 * The ghost is a clone of the badge on <body>, so it survives virtualization.
 *
 * Drop targets are elements carrying `data-drop-branch="<name>"`.
 */
export class BranchDrag {
  /** The branch being dragged, once the pointer moved past the threshold. */
  source = $state<string | null>(null);
  /** The branch under the cursor that the source would drop on. */
  over = $state<string | null>(null);

  private pending: { name: string; el: HTMLElement; x: number; y: number } | null = null;
  private ghost: HTMLElement | null = null;
  private ghostOffset = { x: 0, y: 0 };
  private lastPoint = { x: 0, y: 0 };
  private autoScrollRaf: number | null = null;

  constructor(private readonly options: BranchDragOptions) {}

  /** pointerdown on a branch label: arm a drag that starts once it moves. */
  pointerDown = (e: PointerEvent, name: string): void => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    this.end();
    this.pending = { name, el: e.currentTarget as HTMLElement, x: e.clientX, y: e.clientY };
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.end);
    window.addEventListener('keydown', this.onKey, true);
    // Released outside the webview (over the editor or VS Code's sidebar), the
    // pointerup never comes here; the window losing focus ends the drag
    // instead of leaving the ghost and the edge auto-scroll running.
    window.addEventListener('blur', this.end);
  };

  /** Resolve the drop target from the point under the cursor. Also call it
   *  after a wheel scroll, which moves rows under a stationary cursor. */
  updateTarget = (): void => {
    if (!this.source) return;
    const el = document.elementFromPoint(this.lastPoint.x, this.lastPoint.y)?.closest<HTMLElement>('[data-drop-branch]');
    const name = el?.dataset.dropBranch ?? null;
    this.over = name && name !== this.source ? name : null;
  };

  /** Cancel any drag in progress (also on teardown). */
  end = (): void => {
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.end);
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('blur', this.end);
    if (this.autoScrollRaf !== null) cancelAnimationFrame(this.autoScrollRaf);
    this.autoScrollRaf = null;
    this.ghost?.remove();
    this.ghost = null;
    document.body.classList.remove('branch-dragging');
    this.pending = null;
    this.source = null;
    this.over = null;
  };

  private onMove = (e: PointerEvent): void => {
    this.lastPoint = { x: e.clientX, y: e.clientY };
    if (!this.source) {
      const p = this.pending;
      if (!p || !exceedsDragThreshold(p.x, p.y, e.clientX, e.clientY)) return;
      this.start(p);
    }
    this.positionGhost();
    this.updateTarget();
  };

  private start(p: { name: string; el: HTMLElement; x: number; y: number }): void {
    this.source = p.name;
    window.getSelection()?.removeAllRanges();
    const rect = p.el.getBoundingClientRect();
    this.ghostOffset = { x: p.x - rect.left, y: p.y - rect.top };
    const ghost = p.el.cloneNode(true) as HTMLElement;
    ghost.classList.remove('drag-over');
    ghost.removeAttribute('tabindex');
    ghost.removeAttribute('data-drop-branch');
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      position: 'fixed', left: '0', top: '0', margin: '0',
      pointerEvents: 'none', zIndex: '10000', opacity: '0.85',
    });
    document.body.appendChild(ghost);
    this.ghost = ghost;
    document.body.classList.add('branch-dragging');
    this.autoScrollRaf = requestAnimationFrame(this.autoScrollTick);
  }

  // Holding the dragged label near the graph's top/bottom edge scrolls it, so a
  // distant target is reachable without the wheel. The scroll event it fires
  // re-resolves the drop target (the graph calls updateTarget on scroll).
  private autoScrollTick = (): void => {
    this.autoScrollRaf = null;
    const container = this.options.scrollContainer();
    if (!this.source || !container) return;
    const rect = container.getBoundingClientRect();
    const dy = autoScrollStep(this.lastPoint.y, rect.top, rect.bottom);
    if (dy !== 0) container.scrollTop += dy;
    this.autoScrollRaf = requestAnimationFrame(this.autoScrollTick);
  };

  private positionGhost(): void {
    if (!this.ghost) return;
    this.ghost.style.transform = `translate(${this.lastPoint.x - this.ghostOffset.x}px, ${this.lastPoint.y - this.ghostOffset.y}px)`;
  }

  private onUp = (e: PointerEvent): void => {
    const source = this.source;
    const target = this.over;
    this.end();
    if (!source) return;
    // The click that follows this pointerup must not select the row or
    // dismiss the menu we are about to open.
    const swallow = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    if (target) this.options.onDrop(source, target, e.clientX, e.clientY);
  };

  private onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !this.source) return;
    e.preventDefault();
    e.stopPropagation();
    this.end();
  };
}
