import type { PipelineJob } from './types';
import { withoutExpressions } from './name-pattern';
import type { Workflow, WorkflowJob, WorkflowJobs } from './workflow-file';

/** A job of a run's workflow, or of one it calls. */
export interface InlinedJob extends WorkflowJob {
  /** With the names of its callers before it. */
  name: string;
  title: string;
  /** Skipped with its caller: GitHub lists only that. */
  gone: boolean;
}

/** GitHub takes 1,000 jobs in a run, and 10 workflows within each other. */
const MAX_JOBS = 2000;
const MAX_DEPTH = 10;

/** The path of a workflow of the same repository, which is written both ways. */
const localPath = (uses: string | undefined) => /^[.$]\/(.*)$/.exec(uses ?? '')?.[1];

/** What a job is called without the values of its matrix: its key where the rest
 *  would read as cut off (`test on ${{ matrix.os }}`). */
function titleOf(callers: string, key: string, name: string): string {
  if (!name.includes('${{')) return callers + name;
  return callers + (/[([|:,/-]\s*$/.test(name.split('${{')[0]) && withoutExpressions(name) || key);
}

/**
 * The jobs of a workflow with those of the ones it calls in the place of the
 * callers, by ids such as `caller / job`. A caller stays one job when its own
 * can't be told apart. `replaced` are the listed jobs that only stand for a
 * skipped caller. Null for too many.
 */
export function inlineCalled({ jobs: top, called }: Workflow, listed: readonly PipelineJob[]): { jobs: Map<string, InlinedJob>; replaced: Set<string> } | null {
  const names = listed.map(job => job.name);
  const byName = new Map(listed.map(job => [job.name, job]));
  const replaced = new Set<string>();
  const found = new Map<string, InlinedJob>();
  let full = false;

  /** Adds the jobs of one file; gives what stands for each: first and last. */
  const add = (jobs: WorkflowJobs, at: { id: string; name: string; paths: readonly string[]; gone: boolean }, before: readonly string[]): string[] => {
    const lasts = new Map<string, string[]>();
    const needed = new Set<string>();
    // Each after those it needs, whose last jobs it waits for.
    const place = (key: string): string[] => {
      const placed = lasts.get(key);
      if (placed) return placed;
      const job = jobs[key];
      for (const need of job.needs) needed.add(need);
      const needs = job.needs.length > 0 ? [...new Set(job.needs.flatMap(place))] : [...before];
      const id = at.id + key;
      const own = job.name ?? key;
      const name = at.name + own;
      const path = localPath(job.uses);
      const file = path !== undefined && !at.paths.includes(path) && at.paths.length < MAX_DEPTH && Object.hasOwn(called, path) ? called[path] : null;
      let last = [id];
      const inside = (gone: boolean, callers: string) => add(file!, { id: `${id} / `, name: callers, paths: [...at.paths, path!], gone }, needs);
      if (full) {
        // Nothing more: the whole is given up.
      } else if (file && at.gone) {
        last = inside(true, `${titleOf(at.name, key, own)} / `);
      } else if (file && !job.matrix && !own.includes('${{') && (!byName.has(name) || byName.get(name)!.skipped || names.some(other => other.startsWith(`${name} / `)))) {
        const gone = byName.get(name)?.skipped === true;
        if (gone) replaced.add(name);
        last = inside(gone, `${name} / `);
      } else {
        found.set(id, { ...job, needs, name, title: titleOf(at.name, key, own), gone: at.gone });
        full = found.size > MAX_JOBS;
      }
      lasts.set(key, last);
      return last;
    };
    const keys = Object.keys(jobs);
    keys.forEach(place);
    return keys.filter(key => !needed.has(key)).flatMap(key => lasts.get(key)!);
  };

  add(top, { id: '', name: '', paths: [], gone: false }, []);
  return full ? null : { jobs: found, replaced };
}
