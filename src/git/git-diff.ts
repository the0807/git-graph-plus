import { DiffContent, type FileContentSource } from './diff-content';
import { mergeNameStatus, parseDiff, parseNameStatus } from './diff-parser';
import { GitError } from './git-error';
import { LineCounts } from './line-counts';
import { MultiCommitDiff } from './multi-commit-diff';
import { buildReversePatch } from './patch-builder';
import { literalPaths } from './pathspec';
import type { RepoHost } from './repo-host';
import type { FileStatus } from './file-status';
import type { ChangedFile, DiffData, StashEntry } from './types';

/**
 * Output flags for every diff whose patch text is parsed or fed back to
 * `git apply`, so the user's diff config can't change its shape:
 * - `--no-ext-diff`: `diff.external` / a diff driver's `command` would print
 *   the tool's own output instead of a unified diff;
 * - `--no-textconv`: a textconv driver rewrites the hunks, which then match
 *   neither the blob text shown beside them nor the file a reverse patch
 *   is applied to;
 * - `--src-prefix`/`--dst-prefix`: `diff.mnemonicPrefix` (`i/`, `w/`, `c/`)
 *   and `diff.noprefix` change the path prefixes the parser strips and that
 *   `git apply -p1` expects;
 * - `--submodule=short`: `diff.submodule` = `log` or `diff` prints a commit
 *   list or the submodule's own diff instead of the pointer change.
 */
export const DIFF_OUTPUT_FLAGS = ['--no-color', '--no-ext-diff', '--no-textconv', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/'];

type CommitFileDiffResult = {
  raw: string;
  parsed: DiffData[];
  oldSource: FileContentSource;
  newSource: FileContentSource;
};

/** The paths a diff of `file` is narrowed to: a renamed file's old path too,
 *  so git still pairs the two sides as a rename instead of an add. */
export function renamePaths(file: string, oldPath: string | undefined): string[] {
  return oldPath && oldPath !== file ? [oldPath, file] : [file];
}

/** The diff of `file` among `diffs` (by either side's path, else the only
 *  one), keyed by `file`: the webview looks diffs up by the path it asked for. */
export function diffForFile(diffs: DiffData[], file: string): DiffData | null {
  const found = diffs.find(d => d.file === file || d.newFile === file) ?? diffs[0];
  return found ? { ...found, file } : null;
}

/** The part of a raw diff (one char per byte) that is about `file`. A copied
 *  file is read with its source's path, so the source's own change is there too. */
function rawDiffOfFile(raw: string, file: string): string {
  const sections = raw.split(/^(?=diff --git )/m);
  if (sections.length < 2) return raw;
  const own = sections.filter(s => parseDiff(Buffer.from(s, 'latin1').toString('utf8'))[0]?.file === file);
  return own.length > 0 ? own.join('') : raw;
}

/** The git access GitDiff needs, provided by GitService. */
export interface DiffGitHost {
  readonly repoPath: string;
  readonly repoHost: RepoHost;
  /** The `gitGraphPlus.diffEncoding` fallback for file text that is not UTF-8. */
  fallbackEncoding(): string | null;
  exec(args: string[], options?: {
    stdin?: string | Buffer;
    maxBufferBytes?: number;
    decode?: 'utf8' | 'content' | 'binary';
  }): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  assertSafePath(path: string, context: string): void;
  /** A commit's parent hashes; empty when it can't be read. */
  commitParents(hash: string): Promise<string[]>;
  stashList(): Promise<StashEntry[]>;
  shortHash(hash: string): Promise<string>;
  getEmptyTreeRef(): Promise<string>;
}

/**
 * Diffs and changed-file lists: a commit against its parent (stashes
 * included), two refs, or a ref and the working tree. Each diff
 * carries both sides' full text when it is small enough.
 */
export class GitDiff {
  private readonly content: DiffContent;
  /** The same for a selection of several commits. */
  readonly multi: MultiCommitDiff;
  readonly lines: LineCounts;

  constructor(private readonly git: DiffGitHost) {
    this.content = new DiffContent(git);
    this.lines = new LineCounts(git, this);
    this.multi = new MultiCommitDiff(git, this, this.content, this.lines);
  }

  /** Diff between two refs; `paths` narrows it to those files (pass a
   *  rename's old and new path together so git still pairs them). */
  async diffCommits(ref1: string, ref2: string, paths?: string[]): Promise<DiffData[]> {
    this.git.assertSafeRef(ref1, 'diff');
    this.git.assertSafeRef(ref2, 'diff');
    // `--` even with no paths, so a ref named like a file isn't ambiguous.
    const args = ['diff', ...DIFF_OUTPUT_FLAGS, ref1, ref2, '--'];
    if (paths?.length) {
      for (const p of paths) this.git.assertSafePath(p, 'diff');
      args.push(...literalPaths(paths));
    }
    const raw = await this.git.exec(args, { decode: 'content' });
    return this.content.attach(parseDiff(raw), { kind: 'ref', ref: ref1 }, { kind: 'ref', ref: ref2 });
  }

  async diffFiles(ref1: string, ref2?: string): Promise<ChangedFile[]> {
    this.git.assertSafeRef(ref1, 'diff');
    if (ref2) this.git.assertSafeRef(ref2, 'diff');
    const args = ['diff', '--name-status', '-z', ref1];
    if (ref2) args.push(ref2);
    args.push('--');
    const raw = await this.git.exec(args);
    return parseNameStatus(raw);
  }

  /**
   * The commit's parents and whether it is one of the repo's stashes (whose
   * parents are: 1 = base commit, 2 = index snapshot, 3 = untracked snapshot
   * when the stash was created with --include-untracked).
   *
   * A stash is internally a merge commit, so the generic merge-diff path would
   * union the diff against every parent — including the untracked snapshot,
   * which is a parentless commit holding only the untracked files. Diffing the
   * stash against that snapshot reports nearly every tracked file as "added"
   * and the untracked files as "deleted" (issue #45). Callers special-case
   * stashes so the changes view shows only what the stash actually changed.
   */
  private async commitShape(hash: string): Promise<{ parents: string[]; stash: boolean }> {
    const parents = await this.git.commitParents(hash);
    // A stash commit has a base and an index parent at least, so a commit with
    // fewer is never one: most clicks then skip `git stash list` entirely.
    if (parents.length < 2) return { parents, stash: false };
    const isStash = await this.stashMatcher();
    return { parents, stash: isStash(hash) };
  }

  /** Tells a stash commit by its hash, full or abbreviated, so every path
   *  that special-cases stashes agrees on which commits are stashes. */
  async stashMatcher(): Promise<(hash: string) => boolean> {
    const stashHashes = (await this.git.stashList()).flatMap(s => (s.hash ? [s.hash] : []));
    const full = new Set(stashHashes);
    return hash => full.has(hash) || stashHashes.some(s => s.startsWith(hash) || hash.startsWith(s));
  }

  /**
   * Starts the first-parent diff before the commit's parents are known, so a
   * click waits on one round of git calls, not two. A root commit has no
   * `hash^`, so a failure here is expected: the caller then takes the root path,
   * or re-runs the diff to surface a real error.
   */
  private firstParentDiff(hash: string, args: string[], paths: string[], decode: 'content' | 'binary' = 'content'): Promise<string | null> {
    const full = [...args, `${hash}^..${hash}`];
    if (paths.length > 0) full.push('--', ...literalPaths(paths));
    return this.git.exec(full, { decode }).then(raw => raw, () => null);
  }

  async showCommitFiles(hash: string): Promise<ChangedFile[]> {
    this.git.assertSafeRef(hash, 'show');

    const firstParent = this.firstParentDiff(hash, ['diff', '--name-status', '-z'], []);
    const { parents, stash } = await this.commitShape(hash);
    if (stash) {
      return this.showStashFiles(hash, parents);
    }

    if (parents.length === 0) {
      // Root commit has no parent - --root compares against empty tree
      const raw = await this.git.exec(['diff-tree', '--no-commit-id', '--name-status', '-z', '-r', '--root', hash]);
      return parseNameStatus(raw);
    }

    // Single-parent and merge commits alike: diff against the first parent.
    // For a merge that is exactly what the merge brought into the branch it
    // landed on (a PR merge shows the PR's changes), matching `git show
    // --first-parent`, GitHub and other git GUIs. Diffing against every parent
    // and unioning the results would also list everything the target branch
    // gained since the fork point, none of which the merge introduced (#98).
    const raw = await firstParent ?? await this.git.exec(['diff', '--name-status', '-z', `${hash}^..${hash}`]);
    return parseNameStatus(raw);
  }

  /**
   * File list for a stash: tracked changes vs the base commit (first parent),
   * plus the untracked snapshot (third parent, when present) whose files are
   * all additions. See {@link commitShape} for why the generic path is wrong.
   */
  private async showStashFiles(
    hash: string,
    parents: string[],
  ): Promise<ChangedFile[]> {
    const { tracked, untracked } = await this.stashFileLists(hash, parents);
    return mergeNameStatus([tracked, untracked]);
  }

  /** A stash's tracked changes (base to stash) and, when it was made with
   *  --include-untracked, the files of its untracked snapshot (third parent). */
  private async stashFileLists(hash: string, parents: string[]): Promise<{ tracked: ChangedFile[]; untracked: ChangedFile[] }> {
    const [base, , untrackedSnapshot] = parents;
    this.git.assertSafeRef(base, 'diff');
    if (untrackedSnapshot) this.git.assertSafeRef(untrackedSnapshot, 'diff');
    const [trackedRaw, untrackedRaw] = await Promise.all([
      this.git.exec(['diff', '--name-status', '-z', `${base}..${hash}`]),
      untrackedSnapshot
        ? this.git.exec(['diff-tree', '--no-commit-id', '--name-status', '-z', '-r', '--root', untrackedSnapshot])
        : Promise.resolve(''),
    ]);
    return { tracked: parseNameStatus(trackedRaw), untracked: parseNameStatus(untrackedRaw) };
  }

  /**
   * Per-file revision pairs for opening a stash in VS Code's multi-diff editor
   * (#128). Each entry names the revision for the left (before) and right
   * (after) side as a concrete object name: the base commit for the left, the
   * stash itself for the right, and the untracked snapshot (third parent) for
   * an untracked file, which the stash commit's own tree doesn't hold. A side
   * where the file doesn't exist (added/deleted) uses the empty tree, the only
   * ref the built-in `git:` content provider renders as empty instead of
   * failing with "file not found".
   */
  async getStashDiffEntries(hash: string): Promise<Array<{
    path: string; status: FileStatus; oldPath?: string; leftRef: string; rightRef: string;
  }>> {
    this.git.assertSafeRef(hash, 'getStashDiffEntries');
    const parents = await this.git.commitParents(hash);
    if (parents.length === 0) throw new GitError(`Not a stash: ${hash}`, null, []);
    const [base, , untrackedSnapshot] = parents;
    const [empty, { tracked, untracked }] = await Promise.all([
      this.git.getEmptyTreeRef(),
      this.stashFileLists(hash, parents),
    ]);

    const entries = tracked.map(f => ({
      ...f,
      leftRef: f.status === 'A' ? empty : base,
      rightRef: f.status === 'D' ? empty : hash,
    }));

    if (untrackedSnapshot) {
      const seen = new Set(entries.map(e => e.path));
      for (const f of untracked) {
        if (seen.has(f.path)) continue;
        entries.push({ path: f.path, status: 'A', leftRef: empty, rightRef: untrackedSnapshot });
      }
    }
    return entries;
  }

  /** One file's diff in a commit. Pass a renamed file's `oldPath` too, so
   *  git still pairs the two sides as a rename. */
  async showCommitDiff(hash: string, file: string, oldPath?: string): Promise<DiffData[]> {
    this.git.assertSafeRef(hash, 'show');
    const paths = renamePaths(file, oldPath);
    for (const p of paths) this.git.assertSafePath(p, 'show');

    const firstParent = this.firstParentDiff(hash, ['diff', ...DIFF_OUTPUT_FLAGS], paths);
    const { parents, stash } = await this.commitShape(hash);
    if (stash) {
      return this.showStashDiff(hash, parents, paths);
    }
    const result = await this.commitFileDiff(hash, paths, 'content', { parents, firstParent });
    return this.content.attach(result.parsed, result.oldSource, result.newSource);
  }

  /**
   * Diff for a single file in a commit, against the appropriate parent, returned
   * as both the raw unified text and its parsed form. Centralising the parent
   * selection here guarantees the displayed diff ({@link showCommitDiff}) and the
   * patch we reverse ({@link reverseCommitChanges}) can never pick different
   * parents.
   */
  private async commitFileDiff(
    hash: string,
    paths: string[],
    decode: 'content' | 'binary' = 'content',
    known?: { parents: string[]; firstParent: Promise<string | null> },
  ): Promise<CommitFileDiffResult> {
    this.git.assertSafeRef(hash, 'diff');
    for (const p of paths) this.git.assertSafePath(p, 'diff');
    const pathspec = paths.length > 0 ? ['--', ...literalPaths(paths)] : [];
    // Raw bytes are for `git apply`, which needs a binary file's content in the
    // patch; the parsed diff only needs to know that it is binary.
    const flags = decode === 'binary' ? [...DIFF_OUTPUT_FLAGS, '--binary'] : DIFF_OUTPUT_FLAGS;
    const firstParent = known?.firstParent ?? this.firstParentDiff(hash, ['diff', ...flags], paths, decode);
    const parents = known?.parents ?? await this.git.commitParents(hash);

    if (parents.length === 0) {
      // Root commit: diff against the empty tree.
      const raw = await this.git.exec(['show', '--root', ...flags, '--format=', hash, ...pathspec], { decode });
      return { raw, parsed: parseDiff(raw), oldSource: { kind: 'empty' }, newSource: { kind: 'ref', ref: hash } };
    }

    // Merge commits use the first parent too, matching showCommitFiles and the
    // whole-commit overview, so the file list, its diffs and the reverse patch
    // all describe the same change (#98).
    const raw = await firstParent ?? await this.git.exec(['diff', ...flags, `${hash}^..${hash}`, ...pathspec], { decode });
    return { raw, parsed: parseDiff(raw), oldSource: { kind: 'ref', ref: parents[0] }, newSource: { kind: 'ref', ref: hash } };
  }

  /**
   * Reverse-apply (undo) a commit's change to one file in the working tree.
   * With no selection, undoes the whole file's change; with a hunk index,
   * undoes that hunk; with line indices, undoes just those changed lines.
   * The result lands in the working tree (unstaged) so the user can review it.
   *
   * `hunkIndex`/`lineIndices` index the diff the way the webview rendered it
   * (see patch-builder / git-parser). Throws if there is nothing to reverse or
   * the patch doesn't apply cleanly (e.g. the working tree has diverged).
   */
  async reverseCommitChanges(
    hash: string,
    file: string,
    selection?: { hunkIndex?: number; lineIndices?: number[] },
    oldPath?: string,
  ): Promise<void> {
    this.git.assertSafeRef(hash, 'apply');
    this.git.assertSafePath(file, 'apply');
    // A renamed file needs both paths, or git reads it as wholly added and
    // the reverse deletes it (see showCommitDiff).
    const paths = renamePaths(file, oldPath);

    // Read the diff as latin1 (one char per byte) and send it back the same way,
    // so the patch git applies is byte-identical to the file's real content
    // whatever its encoding (UTF-8, EUC-KR, ...). The hunk/line selection only
    // looks at diff structure, which is ASCII.
    const readRaw = async (of: string[]) => rawDiffOfFile((await this.commitFileDiff(hash, of, 'binary')).raw, file);
    let raw = await readRaw(paths);
    // Undoing a whole copy removes it. Its patch would create the source, which
    // is still there; without the source git reads the copy as an added file.
    if (selection?.hunkIndex === undefined && /^copy from /m.test(raw.split('\n@@', 1)[0])) raw = await readRaw([file]);
    if (!raw.trim()) {
      throw new GitError(`No changes to reverse for ${file} in ${await this.git.shortHash(hash)}`, null, []);
    }

    const patch = selection && selection.hunkIndex !== undefined
      ? buildReversePatch(raw, selection.hunkIndex, selection.lineIndices)
      : raw;

    // --recount lets git fix up the line counts of our reconstructed hunks;
    // applying without --cached touches only the working tree. nowarn: the
    // user's apply.whitespace could refuse the patch (`error`) or rewrite the
    // lines it restores (`fix`).
    await this.git.exec(['apply', '--reverse', '--recount', '--whitespace=nowarn'], { stdin: Buffer.from(patch, 'latin1') });
  }

  /**
   * Diff for a stash: tracked changes vs the base commit (first parent), plus
   * the untracked snapshot (third parent, when present) shown as additions.
   * See {@link commitShape} for why the generic path is wrong.
   */
  private async showStashDiff(hash: string, parents: string[], paths: string[]): Promise<DiffData[]> {
    this.git.assertSafeRef(parents[0], 'diff');
    const trackedArgs = ['diff', ...DIFF_OUTPUT_FLAGS, `${parents[0]}..${hash}`, '--', ...literalPaths(paths)];
    const tracked = await this.content.attach(
      parseDiff(await this.git.exec(trackedArgs, { decode: 'content' })),
      { kind: 'ref', ref: parents[0] },
      { kind: 'ref', ref: hash },
    );

    // A requested file that lives in the tracked diff needs no untracked lookup.
    if (tracked.length > 0) return tracked;

    let untracked: DiffData[] = [];
    if (parents.length >= 3) {
      this.git.assertSafeRef(parents[2], 'diff');
      const untrackedArgs = ['show', '--root', ...DIFF_OUTPUT_FLAGS, '--format=', parents[2], '--', ...literalPaths(paths)];
      untracked = await this.content.attach(
        parseDiff(await this.git.exec(untrackedArgs, { decode: 'content' })),
        { kind: 'empty' },
        { kind: 'ref', ref: parents[2] },
      );
    }

    return untracked;
  }

  /** Diff from `hash` to the working tree; `paths` narrows it like {@link diffCommits}. */
  async diffCommitToWorking(hash: string, paths?: string[]): Promise<DiffData[]> {
    this.git.assertSafeRef(hash, 'diff');
    const args = ['diff', ...DIFF_OUTPUT_FLAGS, hash, '--'];
    if (paths?.length) {
      for (const p of paths) this.git.assertSafePath(p, 'diff');
      args.push(...literalPaths(paths));
    }
    const raw = await this.git.exec(args, { decode: 'content' });
    return this.content.attach(parseDiff(raw), { kind: 'ref', ref: hash }, { kind: 'working' });
  }

  /** One file's staged change (HEAD to the index), or the one that isn't
   *  staged (the index to the working tree). */
  async uncommittedFileDiff(file: string, staged: boolean, oldPath?: string): Promise<DiffData[]> {
    const paths = renamePaths(file, oldPath);
    for (const p of paths) this.git.assertSafePath(p, 'diff');
    const read = (args: string[]) => this.git.exec(['diff', ...DIFF_OUTPUT_FLAGS, ...args, '--', ...literalPaths(paths)], { decode: 'content' });
    const range = staged ? ['--cached'] : [];
    // Read along with the check below, as few files are in conflict. A failure
    // counts only where this diff is used, which then reads it again.
    const early = read(range).then(raw => raw, () => null);
    // The index has no one version of a file in conflict.
    if (await this.git.exec(['ls-files', '--unmerged', '-z', '--', ...literalPaths([file])])) {
      return this.content.attach(parseDiff(await read(['HEAD'])), { kind: 'ref', ref: 'HEAD' }, { kind: 'working' });
    }
    const index: FileContentSource = { kind: 'index' };
    const tracked = parseDiff(await early ?? await read(range));
    if (staged) return this.content.attach(tracked, { kind: 'ref', ref: 'HEAD' }, index);
    return tracked.length > 0 ? this.content.attach(tracked, index, { kind: 'working' }) : this.untrackedDiff(file);
  }

  /** A file git doesn't track, as wholly added. */
  private async untrackedDiff(file: string): Promise<DiffData[]> {
    const listed = await this.git.exec(['ls-files', '--others', '-z', '--', ...literalPaths([file])]);
    if (!listed.split('\0').includes(file)) return [];
    let raw: string;
    try {
      raw = await this.git.exec(['diff', '--no-index', ...DIFF_OUTPUT_FLAGS, '--', '/dev/null', file], { decode: 'content' });
    } catch (err) {
      // Exit 1 just says that the two differ.
      if (!(err instanceof GitError) || err.exitCode !== 1) throw err;
      raw = err.stdout;
    }
    return this.content.attach(parseDiff(raw), { kind: 'empty' }, { kind: 'working' });
  }
}
