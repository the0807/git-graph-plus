/** Two badges of a row: a remote branch's, and the current branch's that a pull
 *  puts in its place. */
interface Takeover {
  /** On the page. */
  badge: HTMLElement;
  /** A copy of the one before. */
  old: HTMLElement;
  /** What the name of the old one has before the branch's: `origin/`. */
  prefix: string;
  /** When it starts, and how long it takes, in ms. */
  delay: number;
  duration: number;
  /** Runs in step with the rest of the row. */
  animate: (el: Element, frames: Keyframe[]) => void;
}

/** Which icon it is, whatever else it is marked with. */
const glyphOf = (icon: Element) => [...icon.classList].find(c => c.startsWith('codicon-'));
const iconsOf = (badge: Element) => [...badge.querySelectorAll<HTMLElement>('.badge-mark > .codicon')];

/**
 * The current branch's badge starts as the remote's looks: the remote's name
 * fades and the branch's slides into its place, the check mark comes, and the
 * color fills it as on a checkout (`.motion-fill` in styles/motion.css). What is
 * after it in the row follows by the layout. Call the result once it is over.
 */
export function takeOver({ badge, old, prefix, delay, duration, animate }: Takeover): () => void {
  const name = badge.querySelector<HTMLElement>('.ref-name');
  const mark = badge.querySelector<HTMLElement>('.badge-mark');
  if (!name || !mark) return () => {};
  const width = badge.offsetWidth;
  const border = badge.clientLeft;
  const nameLeft = name.offsetLeft;

  const added = document.createElement('span');
  added.textContent = prefix;
  name.prepend(added);
  // A long name is cut where a letter ends (snug-ellipsis.ts): from there to all of it.
  const cut = old.querySelector<HTMLElement>('.ref-name')?.style.maxWidth;
  if (cut) animate(name, [{ maxWidth: cut }, { maxWidth: name.style.maxWidth || `${name.scrollWidth}px` }]);
  animate(name, [{ textIndent: '0px' }, { textIndent: `${-added.getBoundingClientRect().width}px` }]);
  const known = new Set(iconsOf(old).map(glyphOf));
  const gap = getComputedStyle(mark).columnGap;
  for (const icon of iconsOf(badge)) {
    if (!known.has(glyphOf(icon))) animate(icon, [{ width: '0px', marginRight: `-${gap}`, opacity: 0 }, { width: `${icon.offsetWidth}px`, marginRight: '0px', opacity: 1 }]);
  }

  // The current branch's badge has another ink, and spaces its parts in another way.
  const request = badge.querySelector('.badge-request');
  const look = () => ({ color: getComputedStyle(badge).color, gap: getComputedStyle(badge).columnGap, margin: request ? getComputedStyle(request).marginLeft : '' });
  const now = look();
  badge.classList.remove('badge-head');
  const before = look();
  badge.classList.add('badge-head');
  animate(badge, [{ columnGap: before.gap }, { columnGap: now.gap }]);
  if (request) animate(request, [{ marginLeft: before.margin }, { marginLeft: now.margin }]);

  // It keeps its room in the name, and is seen as a copy that fades where it is: it
  // would be cut off at the icons, and a part of a filled name can't fade.
  added.style.visibility = 'hidden';
  const fading = name.cloneNode() as HTMLElement;
  fading.textContent = prefix;
  Object.assign(fading.style, { position: 'absolute', left: `${name.offsetLeft}px`, top: `${name.offsetTop}px`, background: 'none', color: before.color });
  badge.append(fading);
  animate(fading, [{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }]);

  const style = {
    '--badge-mark-width': `${border + mark.offsetWidth}px`,
    '--badge-name-left': `${border + nameLeft}px`,
    '--badge-width': `${width}px`,
    'animation-delay': `${delay}ms`,
    'animation-duration': `${duration}ms`,
    // The color stays until the class goes, or the badge would be without it in between.
    'animation-fill-mode': 'both',
  };
  for (const [property, value] of Object.entries(style)) badge.style.setProperty(property, value);
  badge.classList.add('motion-fill');
  return () => {
    added.remove();
    fading.remove();
    badge.classList.remove('motion-fill');
    for (const property of Object.keys(style)) badge.style.removeProperty(property);
  };
}
