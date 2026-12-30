import { hoverCards, tooltipsSuppressed } from '../actions/tooltip';
import { HOVER_DELAY_MS } from '../hover-delay';

/** A hover card the graph draws once, outside its rows, which fade and clip:
 *  the row it is about, and what it points at. */
export class HoverCard {
  at = $state.raw<{ hash: string; anchor: DOMRect } | null>(null);

  /** What the pointer or the focus came to last, while its card waits. */
  private waiting: { hash: string; timer: ReturnType<typeof setTimeout> } | null = null;

  constructor() {
    hoverCards.add(this.dismiss);
  }

  show(hash: string, anchor: Element): void {
    // The card would cover an open menu, which gives the focus back as it closes.
    if (tooltipsSuppressed()) return;
    // A click under the pointer focuses it too.
    if (this.at?.hash === hash || this.waiting?.hash === hash) return;
    this.stopWaiting();
    this.at = null;
    const timer = setTimeout(() => {
      this.waiting = null;
      this.at = { hash, anchor: anchor.getBoundingClientRect() };
    }, HOVER_DELAY_MS);
    this.waiting = { hash, timer };
  }

  /** The pointer left what `hash` has, or it is gone. */
  hide(hash: string): void {
    if (this.waiting?.hash === hash) this.stopWaiting();
    if (this.at?.hash === hash) this.at = null;
  }

  /** Whichever card shows or waits. */
  dismiss = (): void => {
    this.stopWaiting();
    this.at = null;
  };

  private stopWaiting(): void {
    clearTimeout(this.waiting?.timer);
    this.waiting = null;
  }
}
