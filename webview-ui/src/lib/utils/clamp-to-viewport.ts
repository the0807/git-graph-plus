/**
 * Where to put a floating box of `size` wanted at (`x`, `y`) so it stays in
 * a `viewport`: pulled left or up by what would overflow, `margin` from the
 * edge, never past the top-left corner.
 */
export function clampToViewport(
  x: number,
  y: number,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 4,
): { x: number; y: number } {
  return {
    x: x + size.width > viewport.width ? Math.max(0, viewport.width - size.width - margin) : x,
    y: y + size.height > viewport.height ? Math.max(0, viewport.height - size.height - margin) : y,
  };
}
