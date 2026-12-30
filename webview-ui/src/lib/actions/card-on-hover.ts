import type { HoverCard } from '../stores/hover-card.svelte';
import { samePoint } from './tooltip';

type Card = Pick<HoverCard, 'show' | 'hide'>;

/** Shows `card` for the row `hash` while the mouse is on the element. */
export function cardOnHover(node: HTMLElement, { card, hash }: { card: Card; hash: string }) {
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
  node.addEventListener('mouseenter', enter);
  node.addEventListener('mouseleave', leave);
  node.addEventListener('contextmenu', menu);
  return {
    update(next: { card: Card; hash: string }) {
      if (next.hash !== hash) leave();
      ({ card, hash } = next);
    },
    destroy() {
      leave();
      node.removeEventListener('mouseenter', enter);
      node.removeEventListener('mouseleave', leave);
      node.removeEventListener('contextmenu', menu);
    },
  };
}
