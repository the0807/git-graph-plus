import { existsSync } from 'fs';
import { stat } from 'fs/promises';
import { join } from 'path';
import { getGitVersion, gitVersionAtLeast, type GitVersion } from './git-binary';
import { resolveGitDirs } from '../services/file-watcher-helpers';
import { logWarning } from '../utils/log';

/** Oldest git trusted to write commit-graph files. 2.36 fixed how generation
 *  number v2 data was handled, and 2.37.2 fixed upgrading generation data from
 *  v1 to v2, which could write wrong generation numbers (and so wrong commit
 *  order) into the file. Older git is left alone. */
export const MIN_COMMIT_GRAPH_GIT: GitVersion = [2, 37, 2];

/** A commit-graph file older than this is rewritten so it covers new commits. */
export const COMMIT_GRAPH_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type CommitGraphResult =
  | 'written'
  | 'up-to-date'
  | 'old-git'
  | 'shallow'
  | 'disabled-by-config'
  | 'managed-chain'
  | 'failed';

// One commit-graph write per repository at a time, across GitService instances.
const commitGraphWrites = new Map<string, Promise<CommitGraphResult>>();

/** The git access GitCommitGraph needs, provided by GitService. */
export interface CommitGraphGitHost {
  readonly repoPath: string;
  exec(args: string[], options?: { silent?: boolean; timeout?: number }): Promise<string>;
  longTimeoutMs(): number;
}

/** Keeps the repository's commit-graph file, which makes the graph's first page fast, written and fresh. */
export class GitCommitGraph {
  constructor(private readonly git: CommitGraphGitHost) {}

  /**
   * Write or refresh the repository's commit-graph file when that is safe and
   * useful. Without it `git log --topo-order` (the graph's order) reads every
   * commit before printing the first one: ~7.8s for the first page of a
   * 1M-commit repo, ~0.7s with the file. It is the same file `git gc` writes by
   * default; it never changes history, and git falls back to reading commits
   * when it is missing or stale. Skipped when:
   * - git is older than {@link MIN_COMMIT_GRAPH_GIT};
   * - the clone is shallow (git doesn't use the file there);
   * - `core.commitGraph` or `gc.writeCommitGraph` is false (the user opted out);
   * - a split chain exists (`git maintenance` or the user manages it);
   * - the single file is younger than `maxAgeMs`.
   * Never throws; a failed write is only recorded in the activity log.
   */
  async ensureCommitGraph(maxAgeMs = COMMIT_GRAPH_MAX_AGE_MS): Promise<CommitGraphResult> {
    const key = this.git.repoPath;
    const running = commitGraphWrites.get(key);
    if (running) return running;
    const p = this.doEnsureCommitGraph(maxAgeMs).finally(() => commitGraphWrites.delete(key));
    commitGraphWrites.set(key, p);
    return p;
  }

  private async doEnsureCommitGraph(maxAgeMs: number): Promise<CommitGraphResult> {
    try {
      const version = await getGitVersion();
      if (!version || !gitVersionAtLeast(version, MIN_COMMIT_GRAPH_GIT)) return 'old-git';

      const { gitDir, commonDir } = resolveGitDirs(this.git.repoPath);
      if (existsSync(join(commonDir, 'shallow')) || existsSync(join(gitDir, 'shallow'))) return 'shallow';

      // `--type=bool` normalizes yes/on/1 and friends; exit 1 = neither is set.
      const cfg = await this.git.exec(
        ['config', '--type=bool', '--get-regexp', '^(core\\.commitgraph|gc\\.writecommitgraph)$'],
        { silent: true },
      ).catch(() => '');
      if (/ false$/m.test(cfg)) return 'disabled-by-config';

      const info = join(commonDir, 'objects', 'info');
      if (existsSync(join(info, 'commit-graphs', 'commit-graph-chain'))) return 'managed-chain';
      const file = await stat(join(info, 'commit-graph')).catch(() => null);
      if (file && Date.now() - file.mtimeMs < maxAgeMs) return 'up-to-date';

      // A full rewrite rather than an incremental (--split) layer: simpler,
      // and the file stays a single layer like `git gc` leaves it.
      await this.git.exec(['commit-graph', 'write', '--reachable', '--no-progress'], {
        timeout: this.git.longTimeoutMs(),
      });
      return 'written';
    } catch (err) {
      logWarning('commit-graph write skipped', err);
      return 'failed';
    }
  }
}
