import type { JobLogText, PipelineJob } from '../../../../../src/pipelines/types';

/** What a LogView reads, to change in a test. */
export function logSource(log: JobLogText | null, job: PipelineJob): { log: JobLogText | null; job: PipelineJob } {
  let shown = $state.raw(log);
  return { get log() { return shown; }, set log(next) { shown = next; }, job };
}
