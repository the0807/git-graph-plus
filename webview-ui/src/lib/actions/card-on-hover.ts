import type { HoverCard } from '../stores/hover-card.svelte';
import { samePoint } from './tooltip';

type Card = Pick<HoverCard, 'show' | 'hide'>;

interface Options {
  card: Card;
  hash: string;
  /** What the mouse has to be on, if not only the element: the closest one that
   *  matches. The card stays at the element. A press there closes it. */
  area?: string;
}

/** Shows `card` for the row `hash` while the mouse is on the element. */
export function cardOnHover(node: HTMLElement, { card, hash, area }: Options) {
  const target = (area ? node.closest<HTMLElement>(area) : null) ?? node;
  // As with a tooltip: when the menu closes over a mouse that didn't move, the
  // browser says that the mouse came in.
  let menuAt: [number, number] | null = null;
  const enter = (e: MouseEvent) => {
    if (menuAt && samePoint(menuAt, e)) return;
    menuAt = null;
    card.show(hash, node);
  };
  const leave = () => card.hide(hash);
  const menu = (e: MouseEvent) => { menuAt = [e.clientX, e.clientY]; };
  target.addEventListener('mouseenter', enter);
  target.addEventListener('mouseleave', leave);
  target.addEventListener('contextmenu', menu);
  if (area) target.addEventListener('pointerdown', leave);
  return {
    update(next: Options) {
      if (next.hash !== hash) leave();
      ({ card, hash } = next);
    },
    destroy() {
      leave();
      target.removeEventListener('mouseenter', enter);
      target.removeEventListener('mouseleave', leave);
      target.removeEventListener('contextmenu', menu);
      target.removeEventListener('pointerdown', leave);
    },
  };
}
