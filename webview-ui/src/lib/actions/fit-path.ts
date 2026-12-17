// Fits a ref path such as `origin/release/v1.5` into `node` by cutting its
// front behind "…" (`…ease/v1.5`) instead of letting CSS cut the end off. The
// tail is the part that tells refs apart, so it is the part to keep, and as
// much of it as fits is shown.
//
// The node must have a bounded width (e.g. `min-width: 0; overflow: hidden`
// inside a flex row). It refits whenever its container is resized.
export function fitPath(node: HTMLElement, path: string) {
  let current = path;

  const fits = (text: string) => {
    node.textContent = text;
    return node.scrollWidth <= node.clientWidth;
  };

  function fit() {
    if (fits(current)) return;
    // The longest tail that fits, found by binary search: one layout read per step.
    let lo = 1;
    let hi = current.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(`…${current.slice(-mid)}`)) lo = mid;
      else hi = mid - 1;
    }
    node.textContent = `…${current.slice(-lo)}`;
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
