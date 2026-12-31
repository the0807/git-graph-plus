type Animate = (el: Element, frames: Keyframe[]) => void;

/** An icon on a badge's block makes its own room as it comes, and the badge widens with it. */
export function bringIcon(icon: HTMLElement, animate: Animate, leaves = false): void {
  const gap = getComputedStyle(icon.parentElement!).columnGap;
  const frames = [{ width: '0px', marginRight: '0px', marginLeft: '0px', opacity: 0 }, { width: `${icon.offsetWidth}px`, marginRight: '0px', marginLeft: '0px', opacity: 1 }];
  // The gap beside it, on the side where the other icons are.
  frames[0][icon.previousElementSibling ? 'marginLeft' : 'marginRight'] = `-${gap}`;
  animate(icon, leaves ? frames.reverse() : frames);
}

const cloudOf = (badge: Element) => badge.querySelector<HTMLElement>('.badge-cloud');

/** Whether the cloud came or went between two looks of a badge. */
export const cloudChanged = (badge: Element, old: Element) => !cloudOf(badge) !== !cloudOf(old);

/**
 * The cloud of a badge comes or goes, as the branch gets an upstream or loses
 * it (cloudChanged). `old` is a copy of the badge before. Call the result once
 * it is over.
 */
export function moveCloud(badge: HTMLElement, old: HTMLElement, animate: Animate): () => void {
  const [now, before] = [cloudOf(badge), cloudOf(old)];
  if (now) bringIcon(now, animate);
  if (now || !before) return () => {};
  const going = before.cloneNode(true) as HTMLElement;
  badge.querySelector('.badge-mark')?.append(going);
  bringIcon(going, animate, true);
  return () => going.remove();
}
