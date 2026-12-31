/** Lines coloured beyond the furthest one drawn, so that scrolling rarely comes
 *  to one without its colours. */
export const LINES_AHEAD = 1000;

/** `old` and `new` count the lines of that side's file, `all` those of the diff. */
export type LineCount = 'old' | 'new' | 'all';

/** How far down a diff its lines have been drawn. Colouring a long one goes no
 *  further than that needs. */
export class DrawnLines {
  private readonly furthest: Record<LineCount, number> = { old: 0, new: 0, all: 0 };
  private waiting: Array<() => void> = [];

  add(count: LineCount, line: number): void {
    if (line <= this.furthest[count]) return;
    this.furthest[count] = line;
    const { waiting } = this;
    this.waiting = [];
    for (const go of waiting) go();
  }

  /** Null when the lines from `line` on are to be coloured now, else resolves
   *  once more are drawn: then ask again. */
  hold(counts: readonly LineCount[], line: number): Promise<void> | null {
    if (counts.some(count => line < this.furthest[count] + LINES_AHEAD)) return null;
    return new Promise(resolve => { this.waiting.push(resolve); });
  }
}
