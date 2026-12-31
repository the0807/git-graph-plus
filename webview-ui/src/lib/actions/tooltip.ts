import { HOVER_DELAY_MS } from '../hover-delay';

// Shared, lazily-bound global handlers so each tooltip instance doesn't add its own
// window listeners (there can be hundreds of tooltips across the virtual-scrolled
// graph, and they churn on every row create/destroy).
//
// Tracks every instance with a tooltip that is either showing OR has a pending
// hover timer. Each entry's hide() cancels the timer and removes the element, so
// hideAll() dismisses both. Only one tooltip should ever be active at a time.
const activeTips = new Set<() => void>();
let globalsBound = false;

// Ref-counted suppression. While > 0, no tooltip may show — used by transient
// foreground overlays (e.g. the right-click context menu) that out-rank the
// tooltip's z-index and would otherwise be covered by a hover tooltip popping
// up over them. See suppressTooltips().
let suppressDepth = 0;

/** The hover cards, which a suppression hides too: they add their hide(). */
export const hoverCards = new Set<() => void>();

export const tooltipsSuppressed = (): boolean => suppressDepth > 0;

function hideAll() {
  // Copy first: hide() mutates the set.
  for (const h of [...activeTips]) h();
}

/**
 * Suppress all tooltips until the returned function is called. Hides anything
 * currently visible and blocks new tooltips (including pending hover timers)
 * for as long as the suppression is held. Ref-counted, so overlapping callers
 * each get their own release and tooltips resume only once all have released.
 */
export function suppressTooltips(): () => void {
  suppressDepth++;
  hideAll();
  for (const hide of hoverCards) hide();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    suppressDepth = Math.max(0, suppressDepth - 1);
  };
}

function bindGlobals() {
  if (globalsBound || typeof window === 'undefined') return;
  globalsBound = true;
  // Hide when the webview loses focus (Alt+Tab, clicking the VS Code sidebar, etc.)
  window.addEventListener('blur', hideAll);
  // Escape should always dismiss any visible tooltip, even when focus is trapped.
  // Before a menu that keeps the key to itself.
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideAll(); }, true);
  // What it tells about moves away from under the mouse.
  window.addEventListener('scroll', hideAll, { capture: true, passive: true });
  // A native HTML5 drag (e.g. dragging a branch badge) does not fire mouseleave on
  // the dragged element in Chromium/Electron, so its tooltip would otherwise stay
  // stuck on screen. dragstart bubbles to window — dismiss everything when one begins.
  window.addEventListener('dragstart', hideAll);
}

/** A function is asked as the mouse comes in, for what only the layout tells. */
type TooltipText = string | ((node: HTMLElement) => string | undefined) | undefined;

const isCut = (el: Element): boolean =>
  el.scrollWidth > el.clientWidth && (el.matches('.truncate') || getComputedStyle(el).textOverflow === 'ellipsis');

/** `text` while the element, or one in it, ends in an ellipsis for want of room. */
export const ifCut = (text: string) => (node: HTMLElement): string | undefined =>
  isCut(node) || [...node.querySelectorAll('*')].some(isCut) ? text : undefined;

/** Whether the mouse is still where it was pressed. */
export const samePoint = ([x, y]: readonly [number, number], e: MouseEvent): boolean => Math.hypot(x - e.clientX, y - e.clientY) < 1.5;

export function tooltip(node: HTMLElement, text: TooltipText) {
  bindGlobals();

  let el: HTMLDivElement | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let mouseX = 0;
  let mouseY = 0;
  let pressedAt: [number, number] | null = null;
  // A button whose menu is open has nothing to tell, and would cover the menu.
  const current = () => (node.getAttribute('aria-expanded') === 'true' ? undefined : typeof text === 'function' ? text(node) : text);

  function position() {
    if (!el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const { width, height } = el.getBoundingClientRect();

    const OFFSET_X = 8;
    const OFFSET_Y = 14;

    let x = mouseX + OFFSET_X;
    let y = mouseY + OFFSET_Y;

    if (x + width > vw - 4) x = mouseX - width - OFFSET_X;
    if (y + height > vh - 4) y = mouseY - height - 4;

    el.style.left = `${Math.max(4, x)}px`;
    el.style.top = `${Math.max(4, y)}px`;
  }

  function onMouseMove(e: MouseEvent) {
    mouseX = e.clientX;
    mouseY = e.clientY;
    position();
  }

  function show(e: MouseEvent) {
    if (!current() || suppressDepth > 0) return;
    // The browser says so too when what the press opened closes over a mouse
    // that didn't move. A press has fractions of a pixel, and this doesn't.
    if (pressedAt && samePoint(pressedAt, e)) return;
    pressedAt = null;
    hide();
    // Entering a nested tooltip element (e.g. a link inside the commit subject
    // span, which also has a tooltip) does not fire mouseleave on the ancestor,
    // so its tooltip would linger and overlap this one. mouseenter fires
    // ancestor-first, so dismissing every other active tooltip here leaves only
    // the innermost hovered element showing one.
    hideAll();
    mouseX = e.clientX;
    mouseY = e.clientY;
    // Track the mouse only while hovering (not for the lifetime of the node).
    node.addEventListener('mousemove', onMouseMove);
    // Register while still pending so a nested hover (or suppression) can cancel us.
    activeTips.add(hide);
    timer = setTimeout(() => {
      const shown = current();
      // A suppression (e.g. context menu) may have opened while we waited.
      if (suppressDepth > 0 || !shown) { hide(); return; }
      el = document.createElement('div');
      el.className = 'vsg-tooltip motion-tip';
      el.textContent = shown;
      document.body.appendChild(el);
      position();
    }, HOVER_DELAY_MS);
  }

  function onPress(e: PointerEvent) {
    pressedAt = [e.clientX, e.clientY];
    hide();
  }

  function hide() {
    if (timer) { clearTimeout(timer); timer = null; }
    node.removeEventListener('mousemove', onMouseMove);
    el?.remove();
    el = null;
    activeTips.delete(hide);
  }

  // Chromium/Electron does not fire mouseleave when `disabled` is set while hovering,
  // so a disabled control could leave its tooltip stuck. Only elements that can be
  // disabled need watching — skip the observer for the many plain span/div tooltips.
  let observer: MutationObserver | null = null;
  if (node instanceof HTMLButtonElement || node instanceof HTMLInputElement) {
    observer = new MutationObserver(() => {
      if ((node as HTMLButtonElement).disabled) hide();
    });
    observer.observe(node, { attributes: true, attributeFilter: ['disabled'] });
  }

  node.addEventListener('mouseenter', show);
  node.addEventListener('mouseleave', hide);
  // Pressed, it has done its part: not until the mouse comes in again.
  node.addEventListener('pointerdown', onPress);

  return {
    update(next: TooltipText) {
      text = next;
      // Not shown nor about to be: what is cut is measured, which is slow.
      if (!el && !timer) return;
      const t = current();
      // An emptied text hides the tooltip rather than leave an empty box.
      if (!t) hide();
      else if (el) { el.textContent = t; position(); }
    },
    destroy() {
      hide();
      observer?.disconnect();
      node.removeEventListener('mouseenter', show);
      node.removeEventListener('mouseleave', hide);
      node.removeEventListener('pointerdown', onPress);
    }
  };
}
