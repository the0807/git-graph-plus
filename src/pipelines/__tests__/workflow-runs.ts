import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import type { PipelineJob } from '../types';
import type { Workflow } from '../workflow-file';

// Runs of real workflows, each as its file says and as GitHub listed its jobs.

const FOLDER = join(__dirname, 'fixtures', 'workflow-runs');

export const jobFixture = (name: string, change: Partial<PipelineJob> = {}): PipelineJob => ({
  id: name, name, stage: null, state: 'passed', allowFailure: false, queuedAt: null, startedAt: null, finishedAt: null, url: '', steps: [], ...change,
});

export interface WorkflowRun { workflow: Workflow; jobs: PipelineJob[] }

export function workflowRun(name: string): WorkflowRun {
  const { workflow, jobs } = JSON.parse(readFileSync(join(FOLDER, `${name}.json`), 'utf8')) as { workflow: Workflow; jobs: Partial<PipelineJob>[] };
  return { workflow, jobs: jobs.map(job => jobFixture(job.name!, job)) };
}

export const WORKFLOW_RUNS = readdirSync(FOLDER).map(file => file.replace('.json', ''));
