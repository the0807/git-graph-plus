import { motionOff } from './motion.svelte';

const FIELDS = 'input, textarea, select';

/** A long diff has more, and copying it would hold up the closing. */
const MAX_ELEMENTS = 10_000;

/** What an element takes from those around it, which its copy doesn't have. */
const INHERITED = ['color', 'font', 'letterSpacing', 'lineHeight', 'textAlign', 'whiteSpace'] as const;

/** What the pointer or the focus changes in a control, which its copy has neither of. */
const TOUCHED = ['color', 'backgroundColor', 'borderColor', 'outline', 'outlineOffset'] as const;

/** A copy that looks as the element does now: with what was typed, ticked and
 *  scrolled to, which cloning leaves out. It must be on the page for the last. */
function lookalike(node: HTMLElement): { copy: HTMLElement; scroll: () => void } {
  const copy = node.cloneNode(true) as HTMLElement;
  const copies = [...copy.querySelectorAll<HTMLElement>('*')];
  const scrolled: Array<() => void> = [];
  [...node.querySelectorAll<HTMLElement>('*')].forEach((el, i) => {
    // Looked up by these, and not to be found in the copy.
    copies[i].removeAttribute('id');
    copies[i].removeAttribute('data-hash');
    if (el.scrollTop > 0) {
      const { scrollTop } = el;
      scrolled.push(() => { copies[i].scrollTop = scrollTop; });
    }
    if (el.matches(':hover, :focus')) {
      const style = getComputedStyle(el);
      for (const name of TOUCHED) copies[i].style[name] = style[name];
    }
    if (!el.matches(FIELDS)) return;
    const [from, to] = [el, copies[i]] as HTMLInputElement[];
    if (from.type === 'checkbox' || from.type === 'radio') {
      // Two radio groups of one name would untick each other.
      to.removeAttribute('name');
      to.checked = from.checked;
    } else to.value = from.value;
  });
  return { copy, scroll: () => { for (const restore of scrolled) restore(); } };
}

/**
 * For `out:leaveCopy`: the element goes at once, so that what is behind
 * it can be used and has the focus, and a copy fades away in its place (the
 * `.motion-leave` of styles/motion.css). With `|global` also when a block around
 * the element goes; for one inside another that leaves, that would be two copies.
 */
export function leaveCopy(node: HTMLElement): { duration: number } {
  if (!motionOff() && node.getElementsByTagName('*').length <= MAX_ELEMENTS) {
    const { top, left, width, height } = node.getBoundingClientRect();
    const { copy, scroll } = lookalike(node);
    const style = getComputedStyle(node);
    for (const name of INHERITED) copy.style[name] = style[name];
    // Read in px, which smaller text in it would inherit as it is: the copy would be taller.
    const ratio = parseFloat(style.lineHeight) / parseFloat(style.fontSize);
    if (ratio > 0) copy.style.lineHeight = String(ratio);
    Object.assign(copy.style, { position: 'fixed', inset: 'auto', margin: '0', boxSizing: 'border-box', top: `${top}px`, left: `${left}px`, width: `${width}px`, height: `${height}px` });
    copy.classList.add('motion-leave');
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    document.body.append(copy);
    scroll();
    const done = (e: AnimationEvent) => { if (e.target === copy) copy.remove(); };
    copy.addEventListener('animationend', done);
    copy.addEventListener('animationcancel', done);
    // Without an animation there is no end to wait for.
    if (['', 'none'].includes(getComputedStyle(copy).animationName ?? '')) copy.remove();
  }
  return { duration: 0 };
}
