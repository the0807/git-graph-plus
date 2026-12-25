import type { PipelineRun } from '../../../src/pipelines/types';
import { commitStore } from './stores/commits.svelte';

/** The subject of the commit a pipeline ran for. GitLab's list lacks it, so it
 *  comes from the graph where the commit is loaded. */
export function runTitle(run: PipelineRun): string {
  return run.title || commitStore.getCommit(run.hash)?.subject || '';
}
