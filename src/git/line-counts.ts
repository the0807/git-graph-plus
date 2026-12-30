import type { GitDiff } from './git-diff';
import { parseNumstat } from './diff-parser';
import { GitError } from './git-error';
import type { GitHost } from './git-host';
import { literalPaths } from './pathspec';
import type { FileLines } from './types';

/** As the diffs count: no tool or text conversion of the user's in between. */
const FLAGS = ['--numstat', '-z', '--no-ext-diff', '--no-textconv'];

/** Untracked files are named one by one, and a command line has an end. */
const UNTRACKED_PER_CALL = 200;
/** More are most likely a build's output: they stay without a count. */
const MAX_UNTRACKED = 1000;

/** How many lines each changed file gained and lost. Read apart from the file
 *  lists: git compares the contents for it, which takes long for many files. */
export class LineCounts {
  constructor(
    private readonly git: Pick<GitHost, 'exec' | 'assertSafeRef' | 'commitParents'>,
    private readonly commits: Pick<GitDiff, 'stashMatcher'>,
  ) {}

  /** Of the files {@link GitDiff.showCommitFiles} lists. */
  async commitLines(hash: string): Promise<FileLines[]> {
    this.git.assertSafeRef(hash, 'diff');
    const parents = await this.git.commitParents(hash);
    if (parents.length === 0) return this.rootLines(hash);
    const [changed, untracked] = await Promise.all([
      this.git.exec(['diff', ...FLAGS, `${hash}^..${hash}`]),
      this.stashedUntrackedLines(hash, parents),
    ]);
    const tracked = parseNumstat(changed);
    const known = new Set(tracked.map(f => f.path));
    return [...tracked, ...untracked.filter(f => !known.has(f.path))];
  }

  /** The third parent of a stash holds its untracked files. */
  private async stashedUntrackedLines(hash: string, parents: readonly string[]): Promise<FileLines[]> {
    return parents.length === 3 && (await this.commits.stashMatcher())(hash) ? this.rootLines(parents[2]) : [];
  }

  private async rootLines(hash: string): Promise<FileLines[]> {
    this.git.assertSafeRef(hash, 'diff');
    return parseNumstat(await this.git.exec(['diff-tree', '--no-commit-id', ...FLAGS, '-r', '--root', hash]));
  }

  /** Of the files {@link GitDiff.diffFiles} lists. */
  async comparedLines(ref1: string, ref2?: string): Promise<FileLines[]> {
    this.git.assertSafeRef(ref1, 'diff');
    if (ref2) this.git.assertSafeRef(ref2, 'diff');
    return parseNumstat(await this.git.exec(['diff', ...FLAGS, ref1, ...(ref2 ? [ref2] : []), '--']));
  }

  /** Of what isn't committed, for staged changes and the others. */
  async uncommittedLines(): Promise<FileLines[]> {
    const [staged, unstaged, untracked] = await Promise.all([
      this.git.exec(['diff', '--cached', ...FLAGS]),
      this.git.exec(['diff', ...FLAGS]),
      this.untrackedLines(),
    ]);
    return [
      ...parseNumstat(staged).map(f => ({ ...f, staged: true })),
      ...[...parseNumstat(unstaged), ...untracked].map(f => ({ ...f, staged: false })),
    ];
  }

  /** git's diffs know nothing of files it doesn't track. */
  private async untrackedLines(): Promise<FileLines[]> {
    const listed = await this.git.exec(['ls-files', '--others', '--exclude-standard', '-z']);
    // A repository in a folder is listed as that folder.
    const paths = listed.split('\0').filter(p => p !== '' && !p.endsWith('/'));
    if (paths.length > MAX_UNTRACKED) return [];
    const out: FileLines[] = [];
    for (let i = 0; i < paths.length; i += UNTRACKED_PER_CALL) {
      out.push(...await this.countLines(paths.slice(i, i + UNTRACKED_PER_CALL)));
    }
    return out;
  }

  private async countLines(paths: string[]): Promise<FileLines[]> {
    let raw: string;
    try {
      // Every line matches nothing in particular; -I leaves out binary files.
      // With `submodule.recurse` set, git refuses --untracked.
      raw = await this.git.exec(['grep', '--untracked', '--no-recurse-submodules', '--no-color', '-I', '-c', '-z', '-e', '', '--', ...literalPaths(paths)]);
    } catch (err) {
      // Exit 1 just means that they are all empty or binary.
      if (err instanceof GitError && err.exitCode === 1) return [];
      throw err;
    }
    return [...raw.matchAll(/([^\0]+)\0(\d+)\n/g)].map(([, path, count]) => ({ path, added: Number(count), deleted: 0 }));
  }
}

/** The counts of several commits, added up per file. */
export function sumLines(lists: FileLines[][]): FileLines[] {
  const sums = new Map<string, FileLines>();
  for (const { path, added, deleted } of lists.flat()) {
    const sum = sums.get(path);
    if (sum) { sum.added += added; sum.deleted += deleted; }
    else sums.set(path, { path, added, deleted });
  }
  return [...sums.values()];
}
