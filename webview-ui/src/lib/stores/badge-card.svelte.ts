import { hoverCards, tooltipsSuppressed } from '../actions/tooltip';
import type { FoldedBadges } from '../badge-fold';
import { HOVER_DELAY_MS } from '../hover-delay';
import type { Commit } from '../types';

/** For the pointer to get from the count to the card. */
const LEAVE_MS = 300;
/** On another count while a card is open. On its way into the card the pointer
 *  can pass one, which is not to take its place. */
const SWITCH_MS = 150;

/** A count of folded badges in the graph, read as it is now. */
export interface BadgeCount extends FoldedBadges {
  commit: Commit;
  /** The color of the commit's dot. */
  nodeColor: string;
  element: HTMLElement;
}

/** Names a count on its element, for a drag to find it by. */
export const COUNT_ATTRIBUTE = 'data-badge-count';

/** The card with the badges a count stands for. It opens as the pointer rests on
 *  the count, or at once by a click or a key, and the pointer can go into it. */
export class BadgeCard {
  at = $state.raw<{ key: string; count: BadgeCount; anchor: DOMRect; byKey: boolean } | null>(null);

  private readonly counts = new Map<string, BadgeCount>();
  /** The count the pointer came to last, while its card waits. */
  private opening: { key: string; timer: ReturnType<typeof setTimeout> } | null = null;
  private closing: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    hoverCards.add(this.dismiss);
  }

  /** Makes a count known while it is drawn. Returns how to end that. */
  add(key: string, count: BadgeCount): () => void {
    this.counts.set(key, count);
    return () => {
      if (this.counts.get(key) === count) this.counts.delete(key);
      if (this.at?.key === key) this.dismiss();
    };
  }

  /** The pointer came to a count. */
  show(key: string): void {
    if (tooltipsSuppressed()) return;
    this.stay();
    if (this.at?.key === key) return;
    this.opening = { key, timer: setTimeout(() => this.open(key), this.at ? SWITCH_MS : HOVER_DELAY_MS) };
  }

  /** The pointer left the count `key`, or that is gone. */
  hide(key: string): void {
    if (this.opening?.key === key || this.at?.key === key) this.leave();
  }

  /** The pointer left the card, or the count it is of. */
  leave = (): void => {
    this.stopOpening();
    // Not from under the keyboard, wherever the pointer is.
    if (!this.at || document.querySelector('.badge-card [data-focus-ring]')) return;
    clearTimeout(this.closing);
    this.closing = setTimeout(this.dismiss, LEAVE_MS);
  };

  /** The pointer is in the card. */
  stay = (): void => {
    this.stopOpening();
    clearTimeout(this.closing);
  };

  private stopOpening(): void {
    clearTimeout(this.opening?.timer);
    this.opening = null;
  }

  /** Opened by a key, the card takes the focus. */
  open(key: string, byKey = false): void {
    this.stay();
    const count = this.counts.get(key);
    this.at = count ? { key, count, anchor: count.element.getBoundingClientRect(), byKey } : null;
  }

  /** What a dragged branch is over: a count opens at once, so that the branch
   *  can be dropped on one in its card. */
  dragOver(el: Element | null): void {
    if (!el) { this.dismiss(); return; }
    const key = el.closest(`[${COUNT_ATTRIBUTE}]`)?.getAttribute(COUNT_ATTRIBUTE);
    const kind = key ? this.counts.get(key)?.kind : undefined;
    if (key && (kind === 'branch' || kind === 'worktree')) {
      this.stay();
      if (this.at?.key !== key) this.open(key);
    } else if (el.closest('.badge-card')) this.stay();
    else if (this.at) this.leave();
  }

  /** The rows moved. */
  follow(): void {
    if (this.at) this.at = { ...this.at, anchor: this.at.count.element.getBoundingClientRect() };
  }

  dismiss = (): void => {
    this.stay();
    this.at = null;
  };
}

export const badgeCard = new BadgeCard();
