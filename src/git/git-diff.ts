import { readFile, stat } from 'fs/promises';
import { join } from 'path';
import { mapLimit } from '../utils/map-limit';
import { GitError } from './git-error';
import { parseDiff } from './git-parser';
import { buildReversePatch } from './patch-builder';
import { decodeContent } from './text-decoding';
import type { DiffData, StashEntry } from './types';

/** Largest file side whose full text rides along with a diff (for whole-file
 *  syntax highlighting). The webview stops highlighting whole files at a few
 *  thousand lines anyway, so bigger files are sent as hunks only instead of
 *  shipping megabytes over IPC. */
export const MAX_DIFF_CONTENT_BYTES = 2 * 1024 * 1024;

/** Max `git show` processes reading file contents for one diff at a time. */
const DIFF_CONTENT_CONCURRENCY = 8;

type FileContentSource =
  | { kind: 'empty' }
  | { kind: 'ref'; ref: string }
  | { kind: 'index' }
  | { kind: 'working' };

type CommitFileDiffResult = {
  raw: string;
  parsed: DiffData[];
  oldSource: FileContentSource;
  newSource: FileContentSource;
};

/** Parse `git diff --name-status`: renames and copies expose the new path and `oldPath`. */
export function parseNameStatus(raw: string): Array<{ path: string; status: string; oldPath?: string }> {
  return raw.trim().split('\n').filter(Boolean).map(line => {
    const parts = line.split('\t');
    const status = parts[0].charAt(0);
    // Renames/copies: `Rxxx\told\tnew` — expose the new path and old path.
    if ((status === 'R' || status === 'C') && parts.length >= 3) {
      return { path: parts[parts.length - 1], status, oldPath: parts[1] };
    }
    return { path: parts.slice(1).join('\t'), status };
  });
}

/** The git access GitDiff needs, provided by GitService. */
export interface DiffGitHost {
  readonly repoPath: string;
  /** The `gitGraphPlus.diffEncoding` fallback for file text that is not UTF-8. */
  fallbackEncoding(): string | null;
  exec(args: string[], options?: {
    stdin?: string | Buffer;
    silent?: boolean;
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
 * Diffs and changed-file lists: the working tree, the index, a commit against
 * its parent (stashes included), two refs, and several commits at once. Each
 * diff carries both sides' full text when it is small enough.
 */
export class GitDiff {
  constructor(private readonly git: DiffGitHost) {}

  async diff(options?: { file?: string; ref1?: string; ref2?: string }): Promise<DiffData[]> {
    const args = ['diff', '--no-color'];

    if (options?.ref1) {
      this.git.assertSafeRef(options.ref1, 'diff');
      args.push(options.ref1);
      if (options?.ref2) {
        this.git.assertSafeRef(options.ref2, 'diff');
        args.push(options.ref2);
      }
    }

    if (options?.file) {
      this.git.assertSafePath(options.file, 'diff');
      args.push('--', options.file);
    }

    const raw = await this.git.exec(args, { decode: 'content' });
    const parsed = parseDiff(raw, options?.file);
    if (options?.ref1 && options?.ref2) {
      return this.attachDiffContent(parsed, { kind: 'ref', ref: options.ref1 }, { kind: 'ref', ref: options.ref2 });
    }
    if (options?.ref1) {
      return this.attachDiffContent(parsed, { kind: 'ref', ref: options.ref1 }, { kind: 'working' });
    }
    return this.attachDiffContent(parsed, { kind: 'index' }, { kind: 'working' });
  }

  async getUncommittedFileDiff(file: string, staged: boolean): Promise<DiffData | null> {
    this.git.assertSafePath(file, 'diff');
    if (staged) {
      const raw = await this.git.exec(['diff', '--no-color', '--cached', '--', file], { decode: 'content' }).catch(() => '');
      const parsed = await this.attachDiffContent(parseDiff(raw, file), { kind: 'ref', ref: 'HEAD' }, { kind: 'index' });
      return parsed[0] ?? null;
    }
    const isTracked = await this.git.exec(['ls-files', '--error-unmatch', '--', file]).then(() => true).catch(() => false);
    if (!isTracked) {
      // --no-index exits with code 1 when differences found (normal); stdout has the diff
      const raw = await this.git.exec(['diff', '--no-color', '--no-index', '--', '/dev/null', file], { decode: 'content' })
        .catch(err => (err instanceof GitError && err.exitCode === 1) ? err.stdout : '');
      const parsed = await this.attachDiffContent(parseDiff(raw, file), { kind: 'empty' }, { kind: 'working' });
      return parsed[0] ?? null;
    }
    const raw = await this.git.exec(['diff', '--no-color', '--', file], { decode: 'content' }).catch(() => '');
    const parsed = await this.attachDiffContent(parseDiff(raw, file), { kind: 'index' }, { kind: 'working' });
    return parsed[0] ?? null;
  }

  /** File text for one side of a diff; null when it is larger than
   *  {@link MAX_DIFF_CONTENT_BYTES} (the diff is then sent without content). */
  private async readFileContent(source: FileContentSource, file: string): Promise<string | null> {
    this.git.assertSafePath(file, 'read file content');
    try {
      if (source.kind === 'empty') return '';
      if (source.kind === 'working') {
        const full = join(this.git.repoPath, file);
        if ((await stat(full)).size > MAX_DIFF_CONTENT_BYTES) return null;
        return decodeContent(await readFile(full), this.git.fallbackEncoding());
      }
      const spec = source.kind === 'index' ? `:${file}` : `${source.ref}:${file}`;
      if (source.kind === 'ref') this.git.assertSafeRef(source.ref, 'read file content');
      return await this.git.exec(['show', spec], { silent: true, decode: 'content', maxBufferBytes: MAX_DIFF_CONTENT_BYTES });
    } catch (err) {
      if (err instanceof GitError && err.exitCode === null && / exceeded \d+ bytes$/.test(err.stderr)) return null;
      // Added/deleted/renamed files may be absent on one side. Treat that side as
      // empty so full-file tokenization can still map the present side accurately.
      return '';
    }
  }

  private async attachDiffContent(
    diffs: DiffData[],
    oldSource: FileContentSource,
    newSource: FileContentSource,
  ): Promise<DiffData[]> {
    // Bounded: a diff over thousands of files would otherwise spawn two
    // `git show` processes per file all at once.
    return mapLimit(diffs, DIFF_CONTENT_CONCURRENCY, async diff => {
      if (diff.isBinary) return diff;
      const oldPath = diff.oldFile ?? diff.file;
      const newPath = diff.newFile ?? diff.file;
      const [oldText, newText] = await Promise.all([
        this.readFileContent(oldSource, oldPath),
        this.readFileContent(newSource, newPath),
      ]);
      if (oldText === null || newText === null) return diff;
      return {
        ...diff,
        content: { oldText, newText, oldPath, newPath },
      };
    });
  }

  /** Diff between two refs; `paths` narrows it to those files (pass a
   *  rename's old and new path together so git still pairs them). */
  async diffCommits(ref1: string, ref2: string, paths?: string[]): Promise<DiffData[]> {
    this.git.assertSafeRef(ref1, 'diff');
    this.git.assertSafeRef(ref2, 'diff');
    const args = ['diff', '--no-color', ref1, ref2];
    if (paths?.length) {
      for (const p of paths) this.git.assertSafePath(p, 'diff');
      args.push('--', ...paths);
    }
    const raw = await this.git.exec(args, { decode: 'content' });
    return this.attachDiffContent(parseDiff(raw), { kind: 'ref', ref: ref1 }, { kind: 'ref', ref: ref2 });
  }

  async diffFiles(ref1: string, ref2?: string): Promise<Array<{ path: string; status: string; oldPath?: string }>> {
    this.git.assertSafeRef(ref1, 'diff');
    if (ref2) this.git.assertSafeRef(ref2, 'diff');
    const args = ['diff', '--name-status'];
    args.push(ref1);
    if (ref2) args.push(ref2);
    const raw = await this.git.exec(args);
    return parseNameStatus(raw);
  }


  private mergeNameStatus(
    lists: Array<Array<{ path: string; status: string; oldPath?: string }>>,
  ): Array<{ path: string; status: string; oldPath?: string }> {
    const priority: Record<string, number> = { R: 5, C: 4, A: 3, D: 2, M: 1 };
    const merged = new Map<string, { path: string; status: string; oldPath?: string }>();
    for (const entries of lists) {
      for (const e of entries) {
        const existing = merged.get(e.path);
        if (!existing || (priority[e.status] ?? 0) > (priority[existing.status] ?? 0)) {
          merged.set(e.path, e);
        }
      }
    }
    return Array.from(merged.values());
  }

  /**
   * If `hash` is one of the repo's stashes, returns its parent hashes
   * (parent 1 = base commit, parent 2 = index snapshot, parent 3 = untracked
   * snapshot when the stash was created with --include-untracked). Returns
   * null for ordinary commits.
   *
   * A stash is internally a merge commit, so the generic merge-diff path would
   * union the diff against every parent — including the untracked snapshot,
   * which is a parentless commit holding only the untracked files. Diffing the
   * stash against that snapshot reports nearly every tracked file as "added"
   * and the untracked files as "deleted" (issue #45). Callers special-case
   * stashes so the changes view shows only what the stash actually changed.
   */
  private async stashParents(hash: string): Promise<string[] | null> {
    const stashes = await this.git.stashList();
    const isStash = stashes.some(s =>
      s.hash && (s.hash === hash || s.hash.startsWith(hash) || hash.startsWith(s.hash)),
    );
    if (!isStash) return null;
    return this.git.commitParents(hash);
  }

  async showCommitFiles(hash: string): Promise<Array<{ path: string; status: string; oldPath?: string }>> {
    this.git.assertSafeRef(hash, 'show');

    const stashParents = await this.stashParents(hash);
    if (stashParents) {
      return this.showStashFiles(hash, stashParents);
    }

    const parents = await this.git.commitParents(hash);

    if (parents.length === 0) {
      // Root commit has no parent - --root compares against empty tree
      const raw = await this.git.exec(['diff-tree', '--no-commit-id', '--name-status', '-r', '--root', hash]);
      return parseNameStatus(raw);
    }

    // Single-parent and merge commits alike: diff against the first parent.
    // For a merge that is exactly what the merge brought into the branch it
    // landed on (a PR merge shows the PR's changes), matching `git show
    // --first-parent`, GitHub and other git GUIs. Diffing against every parent
    // and unioning the results would also list everything the target branch
    // gained since the fork point, none of which the merge introduced (#98).
    const raw = await this.git.exec(['diff', '--name-status', `${hash}^..${hash}`]);
    return parseNameStatus(raw);
  }

  /**
   * File list for a stash: tracked changes vs the base commit (first parent),
   * plus the untracked snapshot (third parent, when present) whose files are
   * all additions. See {@link stashParents} for why the generic path is wrong.
   */
  private async showStashFiles(
    hash: string,
    parents: string[],
  ): Promise<Array<{ path: string; status: string; oldPath?: string }>> {
    const lists: Array<Array<{ path: string; status: string; oldPath?: string }>> = [];

    this.git.assertSafeRef(parents[0], 'diff');
    const tracked = await this.git.exec(['diff', '--name-status', `${parents[0]}..${hash}`]);
    lists.push(parseNameStatus(tracked));

    if (parents.length >= 3) {
      this.git.assertSafeRef(parents[2], 'diff');
      const untracked = await this.git.exec(
        ['diff-tree', '--no-commit-id', '--name-status', '-r', '--root', parents[2]],
      );
      lists.push(parseNameStatus(untracked));
    }

    return this.mergeNameStatus(lists);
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
    path: string; status: string; oldPath?: string; leftRef: string; rightRef: string;
  }>> {
    this.git.assertSafeRef(hash, 'getStashDiffEntries');
    const parents = await this.git.commitParents(hash);
    if (parents.length === 0) throw new GitError(`Not a stash: ${hash}`, null, []);
    const [base, , untrackedSnapshot] = parents;
    this.git.assertSafeRef(base, 'getStashDiffEntries');
    const empty = await this.git.getEmptyTreeRef();

    const entries = parseNameStatus(
      await this.git.exec(['diff', '--name-status', `${base}..${hash}`]),
    ).map(f => ({
      ...f,
      leftRef: f.status === 'A' ? empty : base,
      rightRef: f.status === 'D' ? empty : hash,
    }));

    if (untrackedSnapshot) {
      this.git.assertSafeRef(untrackedSnapshot, 'getStashDiffEntries');
      const seen = new Set(entries.map(e => e.path));
      const untracked = parseNameStatus(await this.git.exec(
        ['diff-tree', '--no-commit-id', '--name-status', '-r', '--root', untrackedSnapshot],
      ));
      for (const f of untracked) {
        if (seen.has(f.path)) continue;
        entries.push({ path: f.path, status: 'A', leftRef: empty, rightRef: untrackedSnapshot });
      }
    }
    return entries;
  }

  async showCommitDiff(hash: string, file?: string): Promise<DiffData[]> {
    this.git.assertSafeRef(hash, 'show');
    if (file) this.git.assertSafePath(file, 'show');

    const stashParents = await this.stashParents(hash);
    if (stashParents) {
      return this.showStashDiff(hash, stashParents, file);
    }

    if (file) {
      const result = await this.commitFileDiff(hash, file);
      return this.attachDiffContent(result.parsed, result.oldSource, result.newSource);
    }

    // Overview (no specific file).
    const parents = await this.git.commitParents(hash);
    if (parents.length === 0) {
      // Root commit: diff against empty tree.
      const parsed = parseDiff(await this.git.exec(['show', '--no-color', '--format=', hash], { decode: 'content' }));
      return this.attachDiffContent(parsed, { kind: 'empty' }, { kind: 'ref', ref: hash });
    }
    // Single-parent commit, or merge overview (first-parent diff).
    const parsed = parseDiff(await this.git.exec(['diff', '--no-color', `${hash}^..${hash}`], { decode: 'content' }));
    return this.attachDiffContent(parsed, { kind: 'ref', ref: parents[0] }, { kind: 'ref', ref: hash });
  }

  /**
   * Diff for a single file in a commit, against the appropriate parent, returned
   * as both the raw unified text and its parsed form. Centralising the parent
   * selection here guarantees the displayed diff ({@link showCommitDiff}) and the
   * patch we reverse ({@link reverseCommitChanges}) can never pick different
   * parents.
   */
  private async commitFileDiff(hash: string, file: string, decode: 'content' | 'binary' = 'content'): Promise<CommitFileDiffResult> {
    this.git.assertSafeRef(hash, 'diff');
    this.git.assertSafePath(file, 'diff');
    const parents = await this.git.commitParents(hash);

    if (parents.length === 0) {
      // Root commit: diff against the empty tree.
      const raw = await this.git.exec(['show', '--no-color', '--format=', hash, '--', file], { decode });
      return { raw, parsed: parseDiff(raw), oldSource: { kind: 'empty' }, newSource: { kind: 'ref', ref: hash } };
    }

    // Merge commits use the first parent too, matching showCommitFiles and the
    // whole-commit overview, so the file list, its diffs and the reverse patch
    // all describe the same change (#98).
    const raw = await this.git.exec(['diff', '--no-color', `${hash}^..${hash}`, '--', file], { decode });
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
  ): Promise<void> {
    this.git.assertSafeRef(hash, 'apply');
    this.git.assertSafePath(file, 'apply');

    // Read the diff as latin1 (one char per byte) and send it back the same way,
    // so the patch git applies is byte-identical to the file's real content
    // whatever its encoding (UTF-8, EUC-KR, ...). The hunk/line selection only
    // looks at diff structure, which is ASCII.
    const { raw } = await this.commitFileDiff(hash, file, 'binary');
    if (!raw.trim()) {
      throw new GitError(`No changes to reverse for ${file} in ${await this.git.shortHash(hash)}`, null, []);
    }

    const patch = selection && selection.hunkIndex !== undefined
      ? buildReversePatch(raw, selection.hunkIndex, selection.lineIndices)
      : raw;

    // --recount lets git fix up the line counts of our reconstructed hunks;
    // applying without --cached touches only the working tree.
    await this.git.exec(['apply', '--reverse', '--recount'], { stdin: Buffer.from(patch, 'latin1') });
  }

  /**
   * Diff for a stash: tracked changes vs the base commit (first parent), plus
   * the untracked snapshot (third parent, when present) shown as additions.
   * See {@link stashParents} for why the generic path is wrong.
   */
  private async showStashDiff(hash: string, parents: string[], file?: string): Promise<DiffData[]> {
    this.git.assertSafeRef(parents[0], 'diff');
    const trackedArgs = ['diff', '--no-color', `${parents[0]}..${hash}`];
    if (file) trackedArgs.push('--', file);
    const tracked = await this.attachDiffContent(
      parseDiff(await this.git.exec(trackedArgs, { decode: 'content' })),
      { kind: 'ref', ref: parents[0] },
      { kind: 'ref', ref: hash },
    );

    // A requested file that lives in the tracked diff needs no untracked lookup.
    if (file && tracked.length > 0) return tracked;

    let untracked: DiffData[] = [];
    if (parents.length >= 3) {
      this.git.assertSafeRef(parents[2], 'diff');
      const untrackedArgs = ['show', '--no-color', '--format=', parents[2]];
      if (file) untrackedArgs.push('--', file);
      untracked = await this.attachDiffContent(
        parseDiff(await this.git.exec(untrackedArgs, { decode: 'content' })),
        { kind: 'empty' },
        { kind: 'ref', ref: parents[2] },
      );
    }

    if (file) return untracked;
    return [...tracked, ...untracked];
  }

  // 3+ multi-select: union file list + per-commit diff sections. Every union file
  // has ≥1 section (it's in the union because some selected commit changed it),
  // so no file is left without a diff. `hashes` is newest-first; sections preserve
  // that order per file.
  async multiCommitSections(hashes: string[]): Promise<{
    files: Array<{ path: string; status: string; oldPath?: string }>;
    sections: Array<{ file: string; commit: string; diff: DiffData }>;
  }> {
    if (hashes.length === 0) throw new GitError('multiCommitSections requires at least one commit', null, []);
    for (const h of hashes) this.git.assertSafeRef(h, 'diff');
    const perCommit = await Promise.all(
      hashes.map(async commit => ({ commit, files: await this.showCommitFiles(commit) })),
    );
    const files = this.mergeNameStatus(perCommit.map(p => p.files));
    const sections: Array<{ file: string; commit: string; diff: DiffData }> = [];
    for (const { commit, files: cf } of perCommit) {
      const allDiffs = await this.showCommitDiff(commit);          // whole-commit diff, 1 git call
      const byFile = new Map(allDiffs.map(d => [d.file, d]));
      for (const f of cf) {
        let d = byFile.get(f.path);
        if (!d) {
          // Safety net: a file in the list that the whole-commit diff parse did
          // not key by the same path. Fetch that file's diff on its own.
          const perFile = await this.showCommitDiff(commit, f.path);
          d = perFile[0];
        }
        if (d) sections.push({ file: f.path, commit, diff: d });
      }
    }
    return { files, sections };
  }

  /** Diff from `hash` to the working tree; `paths` narrows it like {@link diffCommits}. */
  async diffCommitToWorking(hash: string, paths?: string[]): Promise<DiffData[]> {
    this.git.assertSafeRef(hash, 'diff');
    const args = ['diff', '--no-color', hash];
    if (paths?.length) {
      for (const p of paths) this.git.assertSafePath(p, 'diff');
      args.push('--', ...paths);
    }
    const raw = await this.git.exec(args, { decode: 'content' });
    return this.attachDiffContent(parseDiff(raw), { kind: 'ref', ref: hash }, { kind: 'working' });
  }
}
