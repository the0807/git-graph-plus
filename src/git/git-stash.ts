import { literalPaths } from './pathspec';
import { pathBatches } from '../utils/path-batches';
import { stashRef } from './ref-names';

/** The git access GitStash needs, provided by GitService. */
export interface StashGitHost {
  exec(args: string[]): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  assertSafePath(file: string, context: string): void;
}

/**
 * Stashes by index (`stash@{n}`): saving one, applying, popping and dropping
 * it, restoring some of its files, and making a branch from it. Listing them
 * stays with the log, which draws them as graph rows.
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
    await this.git.exec(args);
  }

  /** The commit at stash@{0}, or null without stashes. Read fresh (not
   *  deduped with a list already in flight) so it can tell whether a
   *  `stash push` just made one. */
  async top(): Promise<string | null> {
    const out = await this.git.exec(['rev-parse', '-q', '--verify', 'refs/stash']).catch(() => '');
    return out.trim() || null;
  }

  /** `stash@{index}`, after checking that the index from the webview is a non-negative integer. */
  private ref(index: number): string {
    if (!Number.isInteger(index) || index < 0) throw new Error('Invalid stash index');
    return stashRef(index);
  }

  /**
   * `git stash branch`: create `name` at the commit the stash was made on,
   * check it out and apply the stash there, dropping it if it applied cleanly.
   * Starting from the stash's own base, it applies without the conflicts a
   * moved branch would give.
   */
  async branch(name: string, index: number): Promise<void> {
    this.git.assertSafeRef(name, 'stash branch');
    await this.git.exec(['stash', 'branch', name, this.ref(index)]);
  }

  async apply(index: number): Promise<void> {
    await this.git.exec(['stash', 'apply', this.ref(index)]);
  }

  async pop(index: number): Promise<void> {
    await this.git.exec(['stash', 'pop', this.ref(index)]);
  }

  async drop(index: number): Promise<void> {
    await this.git.exec(['stash', 'drop', this.ref(index)]);
  }

  async restoreFiles(index: number, paths: string[]): Promise<void> {
    const ref = this.ref(index);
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
