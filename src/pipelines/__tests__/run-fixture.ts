import type { PipelineRun } from '../types';

/** Run number `n`, started n minutes into 2026. */
export function run(n: number, change: Partial<PipelineRun> = {}): PipelineRun {
  const startedAt = new Date(Date.UTC(2026, 0, 1) + n * 60_000).toISOString();
  return {
    id: String(n), name: 'CI', number: String(n), state: 'passed', ref: 'main', refKind: 'branch', hash: String(n).padStart(40, '0'),
    title: `commit ${n}`, actor: 'ann', startedAt, finishedAt: startedAt, url: `https://github.com/o/r/actions/runs/${n}`, workflow: '1', ...change,
  };
}
