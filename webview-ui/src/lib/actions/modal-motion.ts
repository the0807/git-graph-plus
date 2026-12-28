import { motionOff } from '../motion.svelte';

/** More than this is laid out again on every frame too slowly. */
const MAX_ELEMENTS = 3000;

/** As a modal opens (`.motion-dialog`), which may still go on. */
const TIMING = { duration: 200, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' };

/** A modal waits this long for its content: `--motion-wait-delay`, after which
 *  its loading sign shows. */
const HOLD_MS = 200;

/**
 * Opens every modal the same way, on its dialog. One that has to load something
 * stays unseen until that is here, and opens with it in its full size; when it
 * takes longer, it opens with the loading sign. From then on it grows or shrinks
 * to a new size instead of jumping there.
 */
export function modalMotion(dialog: HTMLElement): { destroy(): void } {
  const overlay = dialog.parentElement;
  const body = dialog.querySelector<HTMLElement>('.modal-body');
  // What is checked beside the buttons has its place already.
  const loads = () => [...dialog.querySelectorAll('.motion-wait')].some(el => !el.closest('.form-actions'));

  let held = false;
  /** Just opened with its content: that size is the first one seen. */
  let fresh = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const loaded = new MutationObserver(() => { if (!loads()) open(); });

  function open() {
    clearTimeout(timer);
    loaded.disconnect();
    held = false;
    overlay?.classList.remove('motion-hold');
    if (loads()) return;
    fresh = true;
    timer = setTimeout(() => { fresh = false; }, 50);
    // It appears with the modal, not once more in it.
    for (const animation of body?.getAnimations?.({ subtree: true }) ?? []) {
      const { target } = animation.effect as KeyframeEffect;
      if (target?.classList.contains('motion-content')) animation.finish();
    }
  }

  if (loads()) {
    held = true;
    overlay?.classList.add('motion-hold');
    loaded.observe(dialog, { childList: true, subtree: true });
    timer = setTimeout(open, HOLD_MS);
  }

  const stopResizing = smoothSize(dialog, body, () => held || fresh);
  return {
    destroy() {
      clearTimeout(timer);
      loaded.disconnect();
      stopResizing();
    },
  };
}

interface Size { height: number; width: number }

/** Not `offsetHeight`, which is rounded: a move would end with a small jump. */
function sizeOf(dialog: HTMLElement): Size {
  const { height, width } = getComputedStyle(dialog);
  return { height: parseFloat(height), width: parseFloat(width) || 0 };
}

const sameSize = (a: Size, b: Size): boolean => a.height === b.height && a.width === b.width;

function smoothSize(dialog: HTMLElement, body: HTMLElement | null, unseen: () => boolean): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {};
  let shown: Size | null = null;
  let windowHeight = window.innerHeight;
  let pressed = false;
  let running: Animation | null = null;
  let widening = false;
  let footerShown = 0;
  /** How much of the footer had no room yet when `running` started. */
  let covered = 0;
  /** What runs beside `running`, and stops with it. */
  let beside: Animation[] = [];

  const resize = new ResizeObserver(() => {
    const [from, to] = [shown, sizeOf(dialog)];
    shown = to;
    const footer = dialog.querySelector<HTMLElement>('.modal-footer');
    const footerHeight = footer?.offsetHeight ?? 0;
    const footerGrowth = footerShown && footerHeight - footerShown;
    footerShown = footerHeight;
    // It follows the window, and a message box that the user drags larger, at once.
    const follows = pressed || window.innerHeight !== windowHeight;
    windowHeight = window.innerHeight;
    if (from === null || sameSize(from, to) || follows || unseen() || motionOff() || dialog.getElementsByTagName('*').length > MAX_ELEMENTS) return;

    // Observed again at the end, which reports the height it has by then: its
    // own steps are not to be followed.
    resize.unobserve(dialog);
    move(from, to, footerGrowth);
  });
  resize.observe(dialog);

  /** Called with the dialog in its new size, `to`.
   *  `footerGrowth`: how much of the footer (a new warning) isn't shown yet. */
  function move(from: Size, to: Size, footerGrowth: number) {
    covered = Math.max(0, Math.min(footerGrowth, to.height - from.height));
    // No scrollbar on the way when there is none at the end.
    const fits = body && body.scrollHeight <= body.clientHeight;
    beside = [
      ...(fits ? [body.animate([{ overflowY: 'hidden' }, { overflowY: 'hidden' }], TIMING)] : []),
      ...(covered ? uncoverFooter(dialog, body, covered) : []),
    ];
    widening = from.width !== to.width;
    const frame = ({ height, width }: Size) => ({ height: `${height}px`, ...(widening && { width: `${width}px` }) });
    running = dialog.animate([frame(from), frame(to)], TIMING);
    running.onfinish = () => { running = null; resize.observe(dialog); };
  }

  // What comes or goes on the way (a list that was still loading) changes where
  // it is to end: it goes on from where it is.
  const redirect = new MutationObserver(() => {
    if (!running || !shown) return;
    const [animation, at, from] = [running, running.currentTime, sizeOf(dialog)];
    // One that the move doesn't hold has changed already.
    if (!widening) from.width = shown.width;
    const moving = [animation, ...beside];
    for (const each of moving) each.cancel();
    const to = sizeOf(dialog);
    if (sameSize(to, shown)) {
      for (const each of moving) {
        each.play();
        each.currentTime = at;
      }
      return;
    }
    animation.onfinish = null;
    const stillCovered = Math.min(covered, Math.max(0, shown.height - from.height));
    const footerHeight = dialog.querySelector<HTMLElement>('.modal-footer')?.offsetHeight ?? 0;
    const footerGrowth = stillCovered + footerHeight - footerShown;
    shown = to;
    footerShown = footerHeight;
    move(from, to, footerGrowth);
  });
  redirect.observe(dialog, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  const press = () => { pressed = true; };
  const release = () => { pressed = false; };
  dialog.addEventListener('pointerdown', press);
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  return () => {
    if (running) running.onfinish = null;
    resize.disconnect();
    redirect.disconnect();
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
  };
}

/**
 * Uncovers the top `height` of a modal's footer as the dialog grows: a new
 * warning comes out from under the options. The body gives up its room at the
 * same pace, or the options would be cut off until the dialog has grown.
 */
function uncoverFooter(dialog: HTMLElement, body: HTMLElement | null, height: number): Animation[] {
  const footer = dialog.querySelector<HTMLElement>('.modal-footer');
  if (!footer) return [];
  const uncovering = [footer.animate([{ clipPath: `inset(${height}px 0 0)` }, { clipPath: 'inset(0)' }], TIMING)];
  if (body) {
    const room = parseFloat(getComputedStyle(body).marginBottom) || 0;
    uncovering.push(body.animate([{ marginBottom: `${room - height}px` }, { marginBottom: `${room}px` }], TIMING));
  }
  return uncovering;
}
