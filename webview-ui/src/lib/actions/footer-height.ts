/**
 * Keeps `--modal-footer-height` on a modal's body: the room the buttons (and
 * the warnings above them) take below it. The modals render them as part of
 * the body, and modal.css places them under it.
 */
export function footerHeight(body: HTMLElement): { destroy(): void } {
  const parts = () => [...body.querySelectorAll<HTMLElement>('.modal-footer, .form-actions')];
  function measure() {
    // The tallest: in a low window `.modal-footer` has no box, only its buttons do.
    const height = Math.max(0, ...parts().map(el => el.offsetHeight && el.offsetHeight + (parseFloat(getComputedStyle(el).marginTop) || 0)));
    body.style.setProperty('--modal-footer-height', `${height}px`);
  }

  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
  function watch() {
    resize?.disconnect();
    for (const el of parts()) resize?.observe(el);
    measure();
  }
  // Some modals show their buttons only once something has loaded.
  const added = new MutationObserver(watch);
  added.observe(body, { childList: true });
  watch();
  return {
    destroy() {
      added.disconnect();
      resize?.disconnect();
    },
  };
}
