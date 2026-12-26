import { resetToFresh } from './reset-store';

/** The graph rows that have an effect of styles/motion.css for a moment. The
 *  time is a little more than the animation's, as a row can be drawn a moment
 *  after it is asked for. */
export class RowEffect {
  hashes = $state.raw<ReadonlySet<string>>(new Set());
  private timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(readonly ms: number) {}

  /** Start it on these rows. One that still has it goes on as it is. */
  show(hashes: readonly string[]): void {
    const added = hashes.filter(hash => !this.hashes.has(hash));
    if (added.length === 0) return;
    this.hashes = new Set([...this.hashes, ...added]);
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      const left = new Set(this.hashes);
      for (const hash of added) left.delete(hash);
      this.hashes = left;
    }, this.ms);
    this.timers.add(timer);
  }

  /** Back to a new store's state, for test isolation only. */
  reset(): void {
    for (const timer of this.timers) clearTimeout(timer);
    resetToFresh(this, new RowEffect(this.ms));
  }
}

/** HEAD's row after a jump to it, tinted (--motion-row-flash). */
export const rowFlashStore = new RowEffect(1200);

/** New commits, whose rows fade in (--motion-row-arrival). */
export const rowArrivalStore = new RowEffect(700);
