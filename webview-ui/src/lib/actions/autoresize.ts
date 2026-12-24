import { afterTick } from '../utils/surface';

/** Keeps a textarea as tall as its text. */
export function autoresize(node: HTMLTextAreaElement) {
  function resize() {
    node.style.height = 'auto';
    // box-sizing is border-box, and scrollHeight leaves the border out: add
    // it, or a single line is 2px short and shows a scrollbar.
    const border = node.offsetHeight - node.clientHeight;
    const wanted = node.scrollHeight + border;
    node.style.height = wanted + 'px';
    // Scroll only once the text outgrows max-height.
    const max = parseFloat(getComputedStyle(node).maxHeight);
    node.style.overflowY = Number.isFinite(max) && wanted > max ? 'auto' : 'hidden';
  }
  // Defer initial resize until after value binding is applied
  afterTick(resize);
  node.addEventListener('input', resize);
  return {
    destroy() { node.removeEventListener('input', resize); },
    update() { afterTick(resize); },
  };
}
