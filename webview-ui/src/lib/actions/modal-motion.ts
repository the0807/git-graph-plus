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
 * to a new height instead of jumping there.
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

  const stopResizing = smoothHeight(dialog, body, () => held || fresh);
  return {
    destroy() {
      clearTimeout(timer);
      loaded.disconnect();
      stopResizing();
    },
  };
}

function smoothHeight(dialog: HTMLElement, body: HTMLElement | null, unseen: () => boolean): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {};
  let shown: number | null = null;
  let windowHeight = window.innerHeight;
  let pressed = false;
  let running: Animation | null = null;
  let footerShown = 0;

  const resize = new ResizeObserver(() => {
    // Not `offsetHeight`, which is rounded: it would end with a small jump.
    const [from, to] = [shown, parseFloat(getComputedStyle(dialog).height)];
    shown = to;
    const footer = dialog.querySelector<HTMLElement>('.modal-footer');
    const footerHeight = footer?.offsetHeight ?? 0;
    const footerGrowth = footerShown && footerHeight - footerShown;
    footerShown = footerHeight;
    // It follows the window, and a message box that the user drags larger, at once.
    const follows = pressed || window.innerHeight !== windowHeight;
    windowHeight = window.innerHeight;
    if (from === null || from === to || follows || unseen() || motionOff() || dialog.getElementsByTagName('*').length > MAX_ELEMENTS) return;

    // No scrollbar on the way when there is none at the end.
    if (body && body.scrollHeight <= body.clientHeight) body.animate([{ overflowY: 'hidden' }, { overflowY: 'hidden' }], TIMING);
    // A new warning comes out from under the options, which it would lie over
    // until the dialog has the room for it.
    if (footer && footerGrowth > 0 && to > from) revealFrom(footer, Math.min(footerGrowth, to - from));
    // Observed again at the end, which reports the height it has by then: its
    // own steps are not to be followed.
    resize.unobserve(dialog);
    running = dialog.animate([{ height: `${from}px` }, { height: `${to}px` }], TIMING);
    running.onfinish = () => { running = null; resize.observe(dialog); };
  });
  resize.observe(dialog);

  const press = () => { pressed = true; };
  const release = () => { pressed = false; };
  dialog.addEventListener('pointerdown', press);
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  return () => {
    if (running) running.onfinish = null;
    resize.disconnect();
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
  };
}

/** Uncovers the top `height` of a modal's footer as the dialog grows. */
function revealFrom(footer: HTMLElement, height: number): void {
  const reveal = footer.animate([{ clipPath: `inset(${height}px 0 0)` }, { clipPath: 'inset(0)' }], TIMING);
  // Once it changes again, the part that is hidden could be the buttons.
  const changed = new MutationObserver(() => { reveal.cancel(); });
  changed.observe(footer, { childList: true, subtree: true });
  const stop = () => { changed.disconnect(); };
  reveal.onfinish = stop;
  reveal.oncancel = stop;
}
