/** Takes an element away at the end of its own animation, or at once if it has
 *  none. Those of what is in it don't count. */
export function removeAfterAnimation(el: HTMLElement): void {
  const done = (e: AnimationEvent) => { if (e.target === el) el.remove(); };
  el.addEventListener('animationend', done);
  el.addEventListener('animationcancel', done);
  if (['', 'none'].includes(getComputedStyle(el).animationName ?? '')) el.remove();
}
