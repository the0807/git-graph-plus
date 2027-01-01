import { describe, expect, it } from 'vitest';
import type { JobLogText, PipelineJob, PipelineState } from '../../../../../src/pipelines/types';
import { LogView } from '../log-view.svelte';

const at = (second: number) => `2026-01-01T00:00:0${second}Z`;
/** Three steps of ten lines each, in the states given. */
function view(state: PipelineState, steps: PipelineState[], errors: number[] = [], lines: string[] = []) {
  const job: PipelineJob = {
    id: '1', name: 'a', stage: null, state, allowFailure: false, queuedAt: null, startedAt: null, finishedAt: null, url: '',
    steps: steps.map((state, i) => ({ name: `s${i}`, state, startedAt: at(i), finishedAt: at(i + 1) })),
  };
  const log: JobLogText = { lines: Array.from({ length: 30 }, (_, i) => lines[i] ?? `line ${i}`), truncated: false, errors, markedErrors: [], marks: steps.map((_, i) => ({ line: i * 10, at: at(i), kind: 'run' })), colors: [] };
  const made = new LogView(() => ({ log, job }));
  made.begin();
  return made;
}
const shown = (v: LogView) => [[...v.folded], v.target?.to ?? null];

describe('LogView', () => {
  it('starts with only the step that failed open, at the first error in it', () => {
    const v = view('failed', ['passed', 'failed', 'passed'], [3, 14, 15]);
    expect(shown(v)).toEqual([[0, 2], { line: 14 }]);
    expect([v.error, v.errors.length]).toEqual([1, 3]);
    expect(shown(view('failed', ['passed', 'failed', 'passed'], [3]))).toEqual([[0, 2], { step: 1 }]);
  });

  it('starts with the steps alone where all went well, and at the end without any', () => {
    expect(shown(view('passed', ['passed', 'passed']))).toEqual([[0, 1], null]);
    expect(shown(view('canceled', ['passed', 'canceled']))).toEqual([[0], { step: 1 }]);
    expect(shown(view('passed', []))).toEqual([[], 'end']);
    expect(shown(view('failed', [], [7]))).toEqual([[], { line: 7 }]);
    // No step says that it failed.
    expect(shown(view('failed', ['passed', 'passed'], [12]))).toEqual([[], { line: 12 }]);
  });

  it('keeps what was folded when it begins again with a new log', () => {
    const v = view('passed', ['passed', 'passed']);
    v.toggle(0);
    v.begin();
    expect([...v.folded]).toEqual([1]);
  });

  it('steps round through the errors, opening what they are in', () => {
    const v = view('failed', ['passed', 'failed', 'passed'], [3, 14]);
    v.stepError(1);
    expect(shown(v)).toEqual([[2], { line: 3 }]);
    v.stepError(-1);
    expect(v.currentError).toBe(14);
  });

  it('searches from a line on, and opens the step of what it finds', () => {
    const v = view('passed', ['passed', 'passed', 'passed'], [], ['needle', ...Array<string>(20).fill('hay'), 'Needle']);
    v.search('needle', 5);
    expect([v.match, v.matches.length, shown(v)]).toEqual([1, 2, [[0, 1], { line: 21 }]]);
    v.stepMatch(1);
    expect(v.currentMatch?.line).toBe(0);
    v.search('nothing', 0);
    expect(v.currentMatch).toBeNull();
    v.stepMatch(1);
    v.search('', 0);
    expect(v.matches).toEqual([]);
  });

  it('folds and opens all', () => {
    const v = view('passed', ['passed', 'passed']);
    v.toggleAll();
    expect([...v.folded]).toEqual([]);
    v.toggleAll();
    expect([...v.folded]).toEqual([0, 1]);
  });
});
