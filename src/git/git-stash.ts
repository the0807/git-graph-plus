import type { GitHost } from './git-host';
import { literalPaths } from './pathspec';
import { pathBatches } from '../utils/path-batches';
import { isFullHash } from './commit-hash';
import { RefusedError } from './git-error';
import { stashRef } from './ref-names';

/** The git access GitStash needs, provided by GitService. */
export interface StashGitHost extends Pick<GitHost, 'inTurn'> {
  exec(args: string[]): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  assertSafePath(file: string, context: string): void;
}

/**
 * Saving a stash, applying, popping and dropping one, restoring some of its
 * files, and making a branch from it. A stash is named by its commit: its
 * index moves whenever another one is made or dropped, and would then name a
 * different stash. What makes or removes one waits for the one before it, so
 * that no index moves between its lookup and its use. Listing them stays with
 * the log, which draws them as graph rows.
 */
export class GitStash {
  constructor(private readonly git: StashGitHost) {}

  async save(message?: string, includeUntracked?: boolean, keepIndex?: boolean): Promise<void> {
    const args = ['stash', 'push'];
    if (message) {
      args.push('-m', message);
    }
    if (includeUntracked) {
      args.push('--include-untracked');
    }
    if (keepIndex) {
      args.push('--keep-index');
    }
    await this.git.inTurn('stash', () => this.git.exec(args));
  }

  /** The commit at stash@{0}, or null without stashes. Read fresh (not
   *  deduped with a list already in flight) so it can tell whether a
   *  `stash push` just made one. */
  async top(): Promise<string | null> {
    const out = await this.git.exec(['rev-parse', '-q', '--verify', 'refs/stash']).catch(() => '');
    return out.trim() || null;
  }

  /** The stash's commit, after checking that what the webview sent is one. */
  private commit(hash: string): string {
    if (!isFullHash(hash)) throw new Error('Invalid stash commit');
    return hash;
  }

  /** The `stash@{n}` the stash has now, for the commands that remove it (git
   *  takes only that form there). */
  private async entry(hash: string): Promise<string> {
    const commit = this.commit(hash);
    const index = (await this.git.exec(['stash', 'list', '--format=%H'])).split('\n').indexOf(commit);
    if (index < 0) throw new RefusedError('stash-gone');
    return stashRef(index);
  }

  /** Run a stash command on the `stash@{n}` the stash has at that moment. */
  private async onEntry(hash: string, args: string[]): Promise<void> {
    await this.git.inTurn('stash', async () => this.git.exec(['stash', ...args, await this.entry(hash)]));
  }

  /**
   * `git stash branch`: create `name` at the commit the stash was made on,
   * check it out and apply the stash there, dropping it if it applied cleanly.
   * Starting from the stash's own base, it applies without the conflicts a
   * moved branch would give.
   */
  async branch(name: string, hash: string): Promise<void> {
    this.git.assertSafeRef(name, 'stash branch');
    await this.onEntry(hash, ['branch', name]);
  }

  async apply(hash: string): Promise<void> {
    await this.git.exec(['stash', 'apply', this.commit(hash)]);
  }

  async pop(hash: string): Promise<void> {
    await this.onEntry(hash, ['pop']);
  }

  async drop(hash: string): Promise<void> {
    await this.onEntry(hash, ['drop']);
  }

  async restoreFiles(hash: string, paths: string[]): Promise<void> {
    const ref = this.commit(hash);
    if (!paths || paths.length === 0) throw new Error('No paths to restore');
    for (const p of paths) {
      this.git.assertSafePath(p, 'stash restore');
    }
    // The stash commit's tree holds only tracked files; files stashed with
    // --include-untracked live in its third parent, so each path is restored
    // from whichever of the two holds it (a folder may need both).
    const untrackedRef = `${ref}^3`;
    // In batches, like the restores below: many selected paths can pass
    // Windows' command-line limit.
    const filesIn = async (treeish: string): Promise<string[]> => {
      const files: string[] = [];
      for (const batch of pathBatches(paths)) {
        const out = await this.git.exec(['ls-tree', '-r', '-z', '--name-only', treeish, '--', ...batch]);
        files.push(...out.split('\0').filter(Boolean));
      }
      return files;
    };
    const hasUntracked = await this.git.exec(['rev-parse', '-q', '--verify', untrackedRef])
      .then(() => true, () => false);
    const [tracked, untracked] = await Promise.all([filesIn(ref), hasUntracked ? filesIn(untrackedRef) : Promise.resolve([])]);
    const holds = (files: string[], p: string) => {
      const dir = p.replace(/\/+$/, '');
      return files.some(f => f === dir || f.startsWith(dir + '/'));
    };
    // A path in neither tree still goes to the tracked restore, so git reports it.
    const fromStash = paths.filter(p => holds(tracked, p) || !holds(untracked, p));
    // In batches: a restored folder can list more files than Windows' command line holds.
    for (const batch of pathBatches(literalPaths(fromStash))) {
      await this.git.exec(['restore', `--source=${ref}`, '--', ...batch]);
    }
    for (const batch of pathBatches(literalPaths(untracked))) {
      await this.git.exec(['restore', `--source=${untrackedRef}`, '--', ...batch]);
    }
  }
}
