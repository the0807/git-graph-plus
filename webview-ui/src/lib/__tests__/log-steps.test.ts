import { describe, expect, it } from 'vitest';
import type { LogMark, PipelineStep } from '../../../../src/pipelines/types';
import { logRows, stepLines, stepRow } from '../log-steps';

const at = (second: number) => `2026-01-01T00:00:${String(second).padStart(2, '0')}Z`;
const step = (name: string, from: number, to: number, state: PipelineStep['state'] = 'passed'): PipelineStep => ({ name, state, startedAt: at(from), finishedAt: at(to) });
const mark = (line: number, second: number, kind: LogMark['kind'] = 'run'): LogMark => ({ line, at: at(second), kind });

describe('stepLines', () => {
  it('finds each step by its time and kind, in order', () => {
    const steps = [
      step('Set up job', 0, 1), step('Run actions/checkout@v5', 1, 1), step('Lint', 1, 2), step('Deploy', 2, 2, 'canceled'), step('Test', 2, 9),
      step('Post Run actions/checkout@v5', 9, 9), step('Complete job', 9, 9),
    ];
    // The one at 5 is an action's own, within Test.
    const marks = [mark(30, 1), mark(50, 1), mark(70, 2), mark(80, 5), mark(90, 9, 'post'), mark(95, 9, 'end')];
    expect(stepLines(steps, marks, false)).toEqual([0, 30, 50, null, 70, 90, 95]);
  });

  it('has no line for a step that wrote none, or whose start was cut off', () => {
    expect(stepLines([step('Set up job', 0, 1), step('Build', 1, 5), step('Test', 5, 9)], [mark(3, 6)], true)).toEqual([null, null, 3]);
    expect(stepLines([step('Set up job', 0, 1), { ...step('Test', 1, 2, 'pending'), startedAt: null, finishedAt: null }], [mark(3, 1)], false)).toEqual([0, null]);
  });
});

describe('logRows', () => {
  it('puts a row before each step and leaves out the lines of folded ones', () => {
    const starts = [null, 2, null, 4];
    expect(logRows(6, starts, new Set())).toEqual([0, 1, stepRow(1), 2, 3, stepRow(3), 4, 5]);
    expect(logRows(6, starts, new Set([1]))).toEqual([0, 1, stepRow(1), stepRow(3), 4, 5]);
    expect(logRows(6, starts, new Set([1, 3]))).toEqual([0, 1, stepRow(1), stepRow(3)]);
    expect(logRows(2, [], new Set())).toEqual([0, 1]);
  });
});
