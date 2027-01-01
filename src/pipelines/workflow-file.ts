import { parse } from 'yaml';

// Which workflow file a GitHub run used, and what it says of the jobs. Nothing
// is taken from a file that may be another one than ran: a wrong line between
// two jobs is worse than none.

export interface WorkflowJob {
  /** With its expressions as written. */
  name?: string;
  needs: string[];
  /** The workflow it calls. */
  uses?: string;
  /** The values written out, by key; null for a key with others that only
   *  GitHub knows. */
  matrix?: Record<string, string[] | null>;
  /** Its failure doesn't fail the run; not told for one that depends on an expression. */
  mayFail?: true;
}

export type WorkflowJobs = Record<string, WorkflowJob>;

export interface Workflow {
  jobs: WorkflowJobs;
  /** Those of the workflows it calls, and that these call, by path. */
  called: Record<string, WorkflowJobs>;
}

/** The fields we read of a run. */
export interface SourceRun {
  event: string;
  path: string;
  head_sha: string;
  head_branch?: string | null;
  repository: { full_name: string };
  /** Null once deleted. */
  head_repository: { full_name: string } | null;
  pull_requests?: { base: { sha: string } }[];
  /** All it can call, also where that was skipped; not on older servers. */
  referenced_workflows?: { path: string; sha: string; ref?: string }[] | null;
}

export interface WorkflowSource {
  sha: string;
  path: string;
  /** The paths of the workflows it calls. */
  called: string[];
  /** Only right if the file is the same at this commit. */
  sameAt?: string;
  /** Only right if the base of the pull request from this branch of a fork has
   *  the same file: the run doesn't tell that base. */
  sameAtBaseOf?: string;
}

/** Not the ones GitHub makes, nor another repository's (`...@ref`). */
const FILE = /^\.github\/workflows\/[^/@]+\.ya?ml$/;
/** These run the file of the commit they are for. */
const ON_COMMIT: ReadonlySet<string> = new Set(['push', 'workflow_dispatch', 'schedule']);
/** What a pull request's run has checked out. */
const MERGE_REF = /^refs\/pull\/\d+\/merge$/;

/** Where the file a run used is; null where that isn't certain. */
export function workflowSource(run: SourceRun): WorkflowSource | null {
  const { event, path, head_sha: head, repository } = run;
  if (!FILE.test(path)) return null;
  const prefix = `${repository.full_name}/`;
  const own = (run.referenced_workflows ?? []).filter(file => file.path.startsWith(prefix))
    .map(({ path, sha, ref }) => ({ path: path.slice(prefix.length).replace(/@.*$/, ''), sha, ref }))
    .filter(file => FILE.test(file.path));
  const at = (sha: string): WorkflowSource => ({ sha, path, called: [...new Set(own.filter(file => file.sha === sha).map(file => file.path))] });
  if (ON_COMMIT.has(event)) return at(head);
  if (event !== 'pull_request') return null;
  // It runs the file of the merge with the base, which only the workflows it
  // calls give away.
  const merges = new Set(own.filter(file => MERGE_REF.test(file.ref ?? '')).map(file => file.sha));
  if (merges.size > 0) return merges.size === 1 ? at([...merges][0]) : null;
  if (!run.head_repository) return null;
  if (run.head_repository.full_name !== repository.full_name) return run.head_branch ? { ...at(head), sameAtBaseOf: run.head_branch } : null;
  const base = run.pull_requests?.[0]?.base.sha;
  return base ? { ...at(head), sameAt: base } : null;
}

const MAX_SIZE = 256 * 1024;
const MAX_JOBS = 1000;
/** Names are looked through for expressions, again and again. */
const MAX_NAME = 1000;

type Fields = ReadonlyMap<unknown, unknown>;
const isFields = (value: unknown): value is Fields => value instanceof Map;
/** A name in the file can be `__proto__` or `constructor`. */
const byName = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

/** A value as GitHub puts it into a name; null for one that isn't written out. */
function written(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return null;
  const text = String(value);
  return text.includes('${{') ? null : text;
}

function matrixOf(matrix: unknown): Record<string, string[] | null> {
  const values = byName<string[] | null>();
  if (!isFields(matrix)) return values;
  const add = (key: string, added: readonly unknown[] | null) => {
    const texts = added?.map(written) ?? [null];
    const before = key in values ? values[key] : [];
    values[key] = before === null || texts.includes(null) ? null : [...before, ...texts.filter(text => text !== null)];
  };
  const include = matrix.get('include');
  for (const [key, list] of matrix) if (key !== 'include' && key !== 'exclude') add(String(key), Array.isArray(list) ? list : null);
  if (Array.isArray(include) && include.every(isFields)) {
    for (const entry of include) for (const [key, value] of entry) add(String(key), [value]);
  } else if (include !== undefined) {
    for (const key of Object.keys(values)) values[key] = null;
  }
  return values;
}

function jobOf(job: unknown): WorkflowJob | null {
  if (!isFields(job)) return null;
  const name = job.get('name') ?? null;
  const needs = job.get('needs') ?? [];
  const uses = job.get('uses');
  const strategy = job.get('strategy');
  if (typeof name === 'object' && name !== null || String(name).length > MAX_NAME) return null;
  const list = Array.isArray(needs) ? needs : [needs];
  if (!list.every(need => typeof need === 'string')) return null;
  return {
    ...(name !== null && { name: String(name) }),
    needs: [...new Set(list)],
    ...(typeof uses === 'string' && { uses }),
    ...(job.get('continue-on-error') === true && { mayFail: true as const }),
    ...(isFields(strategy) && strategy.has('matrix') && { matrix: matrixOf(strategy.get('matrix')) }),
  };
}

/** Whether every need is a job, and none waits for itself. */
function isSound(jobs: WorkflowJobs): boolean {
  const waiting = new Map(Object.entries(jobs).map(([id, job]) => [id, job.needs.length]));
  const dependents = new Map<string, string[]>(Object.keys(jobs).map(id => [id, []]));
  for (const [id, { needs }] of Object.entries(jobs)) {
    for (const need of needs) {
      const others = dependents.get(need);
      if (!others) return false;
      others.push(id);
    }
  }
  const ready = [...waiting].filter(([, count]) => count === 0).map(([id]) => id);
  for (const id of ready) {
    for (const other of dependents.get(id)!) {
      const left = waiting.get(other)! - 1;
      waiting.set(other, left);
      if (left === 0) ready.push(other);
    }
  }
  return ready.length === waiting.size;
}

/** The jobs of a workflow file, which anybody can have written; null for one
 *  that isn't as GitHub takes it. */
export function parseWorkflow(text: string): WorkflowJobs | null {
  if (text.length > MAX_SIZE) return null;
  let file: unknown;
  try {
    // Maps, keys not compared, and errors without the lines they are in: else a
    // small file made for it takes minutes.
    file = parse(text, { schema: 'core', maxAliasCount: 100, logLevel: 'silent', mapAsMap: true, uniqueKeys: false, prettyErrors: false });
  } catch {
    // Not YAML: GitHub couldn't have run it either, or reads it another way.
    return null;
  }
  const entries = isFields(file) ? file.get('jobs') : null;
  if (!isFields(entries) || entries.size === 0 || entries.size > MAX_JOBS) return null;
  const jobs: WorkflowJobs = byName();
  for (const [id, fields] of entries) {
    const job = jobOf(fields);
    if (!job) return null;
    jobs[String(id)] = job;
  }
  return isSound(jobs) ? jobs : null;
}
