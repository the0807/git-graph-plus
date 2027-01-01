import { untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import type { JobLogText, PipelineJob } from '../../../../src/pipelines/types';
import { byLine } from '../log-parts';
import { findInLog } from '../log-search';
import { stepLines } from '../log-steps';

/** Where the log is to scroll to. */
export type LogTarget = { line: number } | { step: number } | 'end';

/** How the log of one job is looked at: what is folded, searched for and gone
 *  to. The bar above the log and the log itself share it. */
export class LogView {
  /** Steps whose lines are folded away. */
  readonly folded = new SvelteSet<number>();
  query = $state('');
  /** Gone to by whoever draws the log; a new object each time. */
  target = $state.raw<{ to: LogTarget } | null>(null);
  private begun = false;
  private pickedError = $state(0);
  private pickedMatch = $state(0);

  readonly log = $derived.by(() => this.source().log);
  readonly steps = $derived.by(() => this.source().job.steps);
  /** The line where each step starts; null for one that isn't in the log. */
  readonly starts = $derived(this.log ? stepLines(this.steps, this.log.marks, this.log.truncated) : this.steps.map(() => null));
  /** The steps in the log, by their place among all. */
  readonly openable = $derived(this.starts.flatMap((start, step) => (start === null ? [] : [step])));
  readonly allFolded = $derived(this.openable.every(step => this.folded.has(step)));

  /** In a job that passed, what only looks like an error is none. */
  readonly errors = $derived.by(() => (!this.log ? [] : this.source().job.state === 'passed' ? this.log.markedErrors : this.log.errors));
  /** Its place among them: there are fewer once a running job passes. */
  readonly error = $derived(Math.max(0, Math.min(this.pickedError, this.errors.length - 1)));
  readonly currentError = $derived(this.errors[this.error] ?? -1);

  readonly matches = $derived(this.log ? findInLog(this.log.lines, this.query) : []);
  readonly match = $derived(Math.max(0, Math.min(this.pickedMatch, this.matches.length - 1)));
  readonly currentMatch = $derived(this.matches[this.match] ?? null);
  readonly matchesByLine = $derived(byLine(this.matches, match => match.line));
  readonly colorsByLine = $derived(byLine(this.log?.colors ?? [], ([line]) => line));

  constructor(private readonly source: () => { log: JobLogText | null; job: PipelineJob }) {}

  /** The step a line is in. */
  stepOf(line: number): number | undefined {
    return this.openable.findLast(step => this.starts[step]! <= line);
  }

  /** How a log first shows: what went wrong, else the steps alone, else its end. */
  begin(): void {
    const { log, openable, starts } = this;
    if (this.begun || !log) return;
    this.begun = true;
    const { job } = untrack(this.source);
    const failed = openable.find(step => this.steps[step].state === 'failed');
    const open = failed ?? (job.state === 'passed' ? undefined : openable.at(-1));
    // Without its step nothing says where a failure is but the errors.
    if (job.state !== 'failed' || failed !== undefined) for (const step of openable) if (step !== open) this.folded.add(step);
    if (job.state === 'failed' && this.errors.length > 0) {
      const from = failed === undefined ? 0 : starts[failed]!;
      const until = openable.find(step => step > (failed ?? Infinity));
      const inStep = this.errors.findIndex(line => line >= from && (until === undefined || line < starts[until]!));
      this.pickedError = Math.max(0, inStep);
      if (failed === undefined || inStep >= 0) this.show(this.currentError);
      else this.target = { to: { step: failed } };
    } else if (openable.length === 0) this.target = { to: 'end' };
    else if (open !== undefined) this.target = { to: { step: open } };
  }

  /** Go to a line, also in a folded step. */
  show(line: number): void {
    const step = this.stepOf(line);
    if (step !== undefined) this.folded.delete(step);
    this.target = { to: { line } };
  }

  toggle(step: number): void {
    if (!this.folded.delete(step)) this.folded.add(step);
  }

  toggleAll(): void {
    const fold = !this.allFolded;
    this.folded.clear();
    if (fold) for (const step of this.openable) this.folded.add(step);
  }

  stepError(by: 1 | -1): void {
    const { length } = this.errors;
    if (length === 0) return;
    this.pickedError = (this.error + by + length) % length;
    this.show(this.currentError);
  }

  /** Search, from a line on. */
  search(query: string, from: number): void {
    this.query = query;
    const next = this.matches.findIndex(match => match.line >= from);
    this.pickedMatch = Math.max(0, next);
    if (this.currentMatch) this.show(this.currentMatch.line);
  }

  stepMatch(by: 1 | -1): void {
    const { length } = this.matches;
    if (length === 0) return;
    this.pickedMatch = (this.match + by + length) % length;
    this.show(this.currentMatch!.line);
  }
}
