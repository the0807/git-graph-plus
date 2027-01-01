import { untrack } from 'svelte';
import { motionOff } from '../motion.svelte';
import { MORPH_TIMING } from './graph-morph';
import { PANEL_TIMING } from './panel-resize-motion.svelte';

/** More than this is measured again on every frame too slowly. */
const MAX_ELEMENTS = 3000;

/**
 * As `cards` is replaced, the cards (`data-card`) that stay slide to their new
 * place and new ones fade in there. `measure` runs on every frame until all
 * are at rest, for the lines to follow them. Call it while the component
 * around them is set up, so that the old places are read before the page changes.
 */
export function followCards(diagram: () => HTMLElement | undefined, cards: () => unknown, measure: () => void): void {
  let before: Map<string, { left: number; top: number }> | null = null;
  const cardsIn = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-card]')];

  $effect.pre(() => {
    void cards();
    const el = untrack(diagram);
    if (!el || untrack(motionOff) || el.getElementsByTagName('*').length > MAX_ELEMENTS) return;
    before = new Map(cardsIn(el).map(card => [card.dataset.card!, { left: card.offsetLeft, top: card.offsetTop }]));
  });
  $effect(() => {
    void cards();
    const [el, was] = [untrack(diagram), before];
    before = null;
    untrack(measure);
    // None before: the diagram has just come, and fades in as a whole.
    if (!el || !was || was.size === 0) return;
    const moving = cardsIn(el).flatMap(card => {
      const from = was.get(card.dataset.card!);
      if (!from) return [card.animate([{ opacity: 0 }, { opacity: 1 }], MORPH_TIMING)];
      const [x, y] = [from.left - card.offsetLeft, from.top - card.offsetTop];
      return x === 0 && y === 0 ? [] : [card.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], MORPH_TIMING)];
    });
    if (moving.length === 0) return;
    let frame = requestAnimationFrame(function follow() {
      measure();
      frame = moving.some(animation => animation.playState === 'running') ? requestAnimationFrame(follow) : 0;
    });
    return () => cancelAnimationFrame(frame);
  });
}

/** How far to scroll for `from`-`to` to be in the view, with `margin` around it. */
function missing(from: number, to: number, start: number, end: number, margin: number): number {
  if (from < start) return from - margin - start;
  return to > end ? to + margin - end : 0;
}

/**
 * Moves what is in a scrolling canvas (`content`) to where it is after
 * `change`, together with the panel that opens or closes below. The browser's
 * own smooth scrolling starts later and takes longer, and there is none where
 * the canvas gets higher and has less to scroll.
 */
export class DiagramGlide {
  private gliding: Animation | null = null;

  /** Call it before the change, and what it returns after. */
  from(content: HTMLElement): (moves?: boolean) => void {
    const was = content.getBoundingClientRect();
    return (moves = true) => {
      this.stop();
      const is = content.getBoundingClientRect();
      const [x, y] = [was.left - is.left, was.top - is.top];
      // Without a height it was hidden, as behind a log as high as the view.
      if (!moves || motionOff() || was.height === 0 || (x === 0 && y === 0)) return;
      this.gliding = content.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], PANEL_TIMING);
    };
  }

  /** Scroll no further than it takes to show `row`, with the whole `card` it
   *  is in where that fits. */
  reveal(canvas: HTMLElement, content: HTMLElement, row: HTMLElement, card: HTMLElement, moves: boolean): void {
    const settle = this.from(content);
    this.stop();
    const view = canvas.getBoundingClientRect();
    const own = row.getBoundingClientRect();
    if (own.left < view.left || own.right > view.right || own.top < view.top || own.bottom > view.bottom) {
      const margin = own.height / 2;
      const whole = card.getBoundingClientRect();
      const at = whole.height + 2 * margin <= view.height ? whole : own;
      canvas.scrollLeft += missing(at.left, at.right, view.left, view.right, margin);
      canvas.scrollTop += missing(at.top, at.bottom, view.top, view.bottom, margin);
    }
    settle(moves);
  }

  private stop(): void {
    this.gliding?.cancel();
    this.gliding = null;
  }
}
