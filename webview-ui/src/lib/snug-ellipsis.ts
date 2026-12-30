/** How much of `room` a name that is cut there takes: the longest start of it
 *  that fits with the ellipsis. `widthTo(i)` is the width of its first `i` characters. */
export function cutWidth(length: number, room: number, ellipsis: number, widthTo: (end: number) => number): number {
  let from = 0;
  let to = length;
  while (from < to) {
    const middle = Math.ceil((from + to) / 2);
    if (widthTo(middle) + ellipsis <= room) from = middle;
    else to = middle - 1;
  }
  return widthTo(from) + ellipsis;
}

/** Makes a name that is cut only as wide as what is left of it: the next letter
 *  has no room, but would leave a gap behind the ellipsis. Call it again when
 *  the text or the room changes, once that is on the page. */
export function snugEllipsis(node: HTMLElement): void {
  node.style.maxWidth = '';
  const text = [...node.childNodes].find(child => child instanceof Text);
  if (!text || node.scrollWidth <= node.clientWidth) return;
  const probe = document.createElement('span');
  probe.textContent = '…';
  probe.style.cssText = 'position: absolute; visibility: hidden;';
  node.append(probe);
  const ellipsis = probe.getBoundingClientRect().width;
  probe.remove();
  // Not `clientWidth`, which is rounded.
  const room = node.getBoundingClientRect().width;
  const start = document.createRange();
  start.setStart(text, 0);
  const width = cutWidth(text.length, room, ellipsis, end => {
    start.setEnd(text, end);
    return start.getBoundingClientRect().width;
  });
  // Rounded up, or the last letter could go.
  node.style.maxWidth = `${Math.min(room, Math.ceil(width))}px`;
}
