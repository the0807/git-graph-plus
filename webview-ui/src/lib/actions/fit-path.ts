// Fits a ref path such as `origin/release/v1.5` into `node` by dropping its
// leading segments behind "…/" (`…/release/v1.5`, then `…/v1.5`) instead of
// letting CSS cut the end off. The tail is the part that tells refs apart, so
// it is the part to keep. If even the last segment overflows, it is shown
// alone for the node's own `text-overflow: ellipsis` to clip: "…/qwe…" with
// an ellipsis at both ends reads as noise.
//
// The node must have a bounded width (e.g. `min-width: 0; overflow: hidden`
// inside a flex row). It refits whenever its container is resized.
export function fitPath(node: HTMLElement, path: string) {
  let current = path;

  function fit() {
    node.textContent = current;
    if (node.scrollWidth <= node.clientWidth) return;
    const segments = current.split('/');
    for (let i = 1; i < segments.length; i++) {
      node.textContent = `…/${segments.slice(i).join('/')}`;
      if (node.scrollWidth <= node.clientWidth) return;
    }
    node.textContent = segments[segments.length - 1];
  }

  fit();
  // Observe the container, not the node: the node's own size follows its text.
  const observed = node.parentElement ?? node;
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => fit());
  observer?.observe(observed);

  return {
    update(next: string) {
      current = next;
      fit();
    },
    destroy() {
      observer?.disconnect();
    },
  };
}
