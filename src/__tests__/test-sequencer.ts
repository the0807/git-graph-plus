import { statSync } from 'fs';
import { relative } from 'path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

/** Files whose time says nothing of their size, in seconds. */
const KNOWN: [RegExp, number][] = [
  // The cases are in action-cases.ts. Windows has no local `sh` to run the last two with.
  [/\/worker\/__tests__\/actions\.test\.ts$/, 13],
  [/\/worker\/__tests__\/actions-(ssh|wsl)\.test\.ts$/, process.platform === 'win32' ? 0 : 21],
  // git-flow starts some 50 git processes per command.
  [/\/git-flow[^/]*\.integration\.test\.ts$/, 15],
  // Waits for a poll after each change.
  [/\/folder-poll\.test\.ts$/, 14],
];
/** They start git and other processes, which is what takes the time. */
const RUNS_GIT = /\/__tests__\/integration\/|\/orca\/worker\//;

/** Roughly how many seconds a test file takes, the same on every machine. */
export function estimateSeconds(path: string, size: number): number {
  const file = path.replace(/\\/g, '/');
  const known = KNOWN.find(([pattern]) => pattern.test(file));
  return known ? known[1] : size * (RUNS_GIT.test(file) ? 0.0004 : 0.00001);
}

export interface Weighed<T> { item: T; path: string; seconds: number }

const slowestFirst = (a: Weighed<unknown>, b: Weighed<unknown>) =>
  b.seconds - a.seconds || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** Deals the files out so that each shard takes about as long, the slowest
 *  first, each to the shard with the least so far. */
export function splitEvenly<T>(files: Weighed<T>[], count: number): T[][] {
  const shards = Array.from({ length: count }, () => ({ items: [] as T[], seconds: 0 }));
  for (const { item, seconds } of [...files].sort(slowestFirst)) {
    const least = shards.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    least.items.push(item);
    least.seconds += seconds;
  }
  return shards.map(shard => shard.items);
}

/**
 * Vitest runs the projects one after the other, so Orca's slowest files would
 * start last and be waited for alone, and it shards by a hash of the path,
 * which gave one Windows job most of the slow files. This goes by time.
 */
export class SlowestFirstSequencer extends BaseSequencer {
  private weigh(spec: TestSpecification, seconds?: number): Weighed<TestSpecification> {
    const path = `${spec.project.name}:${relative(this.ctx.config.root, spec.moduleId).replace(/\\/g, '/')}`;
    return { item: spec, path, seconds: seconds ?? estimateSeconds(spec.moduleId, statSync(spec.moduleId).size) };
  }

  /** By the estimate alone: the jobs must agree, and each has its own cache. */
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    return splitEvenly(files.map(file => this.weigh(file)), count)[index - 1];
  }

  /** What failed last time first, then by the time it took then, if known. */
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const order = (spec: TestSpecification) => spec.project.config.sequence.groupOrder;
    return files.map(spec => {
      const last = this.ctx.cache.getFileTestResults(`${spec.project.name}:${relative(this.ctx.config.root, spec.moduleId)}`);
      return this.weigh(spec, last && (last.failed ? Infinity : last.duration / 1000));
    }).sort((a, b) => order(a.item) - order(b.item) || (a.seconds === b.seconds ? 0 : slowestFirst(a, b))).map(({ item }) => item);
  }
}
