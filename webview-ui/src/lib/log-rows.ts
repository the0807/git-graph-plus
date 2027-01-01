import { wrapLine } from './log-wrap';

// What a log shows from top to bottom: its lines, in pieces where they wrap,
// and a head for each step.

/** A piece of a line, or the head of a step. */
export interface LogRow {
  /** Of a step, `headOf()` it. */
  line: number;
  start: number;
  end: number;
}

/** Below zero, to tell it from a line's. Undoes itself. */
export const headOf = (step: number) => -1 - step;

/**
 * `starts` are the lines where the steps start, null for a step that isn't in
 * the log: it has only its head, after the step before. `cols` is where lines
 * wrap; null for not at all.
 */
export function logRows(lines: readonly string[], starts: readonly (number | null)[], folded: ReadonlySet<number>, cols: number | null): LogRow[] {
  const rows: LogRow[] = [];
  let line = 0;
  let hidden = false;
  const addUntil = (end: number) => {
    for (; line < end; line++) {
      if (hidden) continue;
      if (cols === null) rows.push({ line, start: 0, end: lines[line].length });
      else for (const { start, end } of wrapLine(lines[line], cols)) rows.push({ line, start, end });
    }
  };
  let waiting: number[] = [];
  const addHeads = () => {
    for (const step of waiting) rows.push({ line: headOf(step), start: 0, end: 0 });
    waiting = [];
  };
  starts.forEach((start, step) => {
    if (start !== null) {
      addUntil(start);
      addHeads();
      hidden = folded.has(step);
    }
    waiting.push(step);
    if (start !== null) addHeads();
  });
  addUntil(lines.length);
  addHeads();
  return rows;
}

/** Where each row is. */
export class LogPlaces {
  private readonly heads: number[] = [];
  private readonly firstRow = new Map<number, number>();

  constructor(readonly rows: readonly LogRow[], private readonly lineHeight: number, private readonly headHeight: number) {
    rows.forEach(({ line, start }, i) => {
      if (line < 0) this.heads.push(i);
      if (start === 0) this.firstRow.set(line, i);
    });
  }

  /** The row of a line or a head; undefined for one that is folded away. */
  rowOf(line: number): number | undefined {
    return this.firstRow.get(line);
  }

  top(row: number): number {
    let [low, high] = [0, this.heads.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.heads[middle] < row) low = middle + 1;
      else high = middle;
    }
    return row * this.lineHeight + low * (this.headHeight - this.lineHeight);
  }

  get height(): number {
    return this.top(this.rows.length);
  }

  /** The row at a height. */
  at(y: number): number {
    let [low, high] = [0, this.rows.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.top(middle + 1) <= y) low = middle + 1;
      else high = middle;
    }
    return Math.min(low, Math.max(0, this.rows.length - 1));
  }

  /** The head over the rows at a height, when it is scrolled past. */
  headBefore(y: number): number | null {
    const row = this.at(y);
    const head = this.heads.findLast(at => at <= row);
    return head !== undefined && this.top(head) < y ? headOf(this.rows[head].line) : null;
  }
}
