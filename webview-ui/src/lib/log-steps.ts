import type { LogMark, PipelineStep } from '../../../src/pipelines/types';

/** What GitHub calls the first and last step of every job. */
const FIRST = 'Set up job';
const LAST = 'Complete job';

const kindOf = (name: string): LogMark['kind'] => (name === LAST ? 'end' : name.startsWith('Post ') ? 'post' : 'run');

/** Whether a step has something in the log. A skipped one has the time of its
 *  neighbors, but wrote nothing. */
export function hasOutput(step: PipelineStep): boolean {
  return step.startedAt !== null && !(step.state === 'canceled' && step.startedAt === step.finishedAt);
}

/**
 * The line of a job's log where each step starts, null for one that isn't in
 * it. The log doesn't say which step a mark is of, and an action can print
 * marks of its own, so a step takes the first one of its time and kind that
 * comes after the step before. `truncated`: the log's start is missing.
 */
export function stepLines(steps: readonly PipelineStep[], marks: readonly LogMark[], truncated: boolean): (number | null)[] {
  let next = 0;
  return steps.map((step, i) => {
    if (i === 0 && step.name === FIRST) return truncated ? null : 0;
    if (!step.startedAt || !hasOutput(step)) return null;
    const from = Date.parse(step.startedAt);
    const to = step.finishedAt ? Date.parse(step.finishedAt) : Infinity;
    const kind = kindOf(step.name);
    const found = marks.findIndex((mark, n) => n >= next && mark.kind === kind && Date.parse(mark.at) >= from && Date.parse(mark.at) <= to);
    if (found < 0) return null;
    next = found + 1;
    return marks[found].line;
  });
}

/** The row that names a step. Below zero, to tell it from a line's. */
export const stepRow = (step: number) => -1 - step;

/** What a log shows from top to bottom: the indexes of its lines and, before
 *  the first line of each step, `stepRow()` of it. A folded step has only that. */
export function logRows(lineCount: number, starts: readonly (number | null)[], folded: ReadonlySet<number>): number[] {
  const rows: number[] = [];
  let line = 0;
  let hidden = false;
  const addUntil = (end: number) => {
    for (; line < end; line++) if (!hidden) rows.push(line);
  };
  starts.forEach((start, step) => {
    if (start === null) return;
    addUntil(start);
    rows.push(stepRow(step));
    hidden = folded.has(step);
  });
  addUntil(lineCount);
  return rows;
}
