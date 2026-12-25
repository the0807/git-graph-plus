import type { PipelineRun, PipelinesData } from '../../../src/pipelines/types';

type Ready = Extract<PipelinesData, { state: 'ready' }>;

/** The pipelines of a connected GitHub repository. */
export function ready(runs: PipelineRun[], change: Partial<Ready> = {}): Ready {
  return {
    remotes: ['origin'], remote: 'origin', state: 'ready', forge: 'github', host: 'github.com', login: null, mayChange: true,
    webUrl: 'https://github.com/o/r', runs, hasMore: false, ...change,
  };
}
