/**
 * Keeps `--modal-footer-height` on a modal's body: the room the buttons (and
 * the warnings above them) take below it. The modals render them as part of
 * the body, and modal.css places them under it.
 *
 * In a modal too tall to grow, a warning takes its room from the part that
 * scrolls. That scrolls along, or the option that brought it would end up
 * below the edge.
 */
export function footerHeight(body: HTMLElement): { destroy(): void } {
  const parts = () => [...body.querySelectorAll<HTMLElement>('.modal-footer, .form-actions')];
  let shown: number | null = null;
  function measure() {
    // The tallest: in a low window `.modal-footer` has no box, only its buttons do.
    const height = Math.max(0, ...parts().map(el => el.offsetHeight && el.offsetHeight + (parseFloat(getComputedStyle(el).marginTop) || 0)));
    if (height === shown) return;
    const { clientHeight, scrollTop } = body;
    body.style.setProperty('--modal-footer-height', `${height}px`);
    // Not when the buttons first come: the modal opens at its top.
    if (shown) body.scrollTop = scrollTop + clientHeight - body.clientHeight;
    shown = height;
  }

  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
  function watch() {
    resize?.disconnect();
    added.disconnect();
    added.observe(body, { childList: true });
    for (const el of parts()) {
      resize?.observe(el);
      // A warning that comes or goes is measured before the modal is drawn. The
      // resize is told of too late: the modal would show in its new height for
      // a frame, before it grows to it (modal-motion.ts).
      added.observe(el, { childList: true, subtree: true });
    }
    measure();
  }
  // Some modals show their buttons only once something has loaded.
  const added = new MutationObserver(watch);
  watch();
  return {
    destroy() {
      added.disconnect();
      resize?.disconnect();
    },
  };
}
