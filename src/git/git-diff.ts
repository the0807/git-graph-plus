import { literalPaths } from './pathspec';
import { mapLimit } from '../utils/map-limit';
import { GitError } from './git-error';
import { parseDiff } from './git-parser';
import { buildReversePatch } from './patch-builder';
import type { RepoHost } from './repo-host';
import { decodeContent } from './text-decoding';
import type { ChangedFile, DiffData, MultiCommitFile, MultiCommitFileCommit, StashEntry } from './types';
import { CAT_FILE_FOUND_RE, parseBatchCheck } from './cat-file';

/** Largest file side whose full text rides along with a diff (for whole-file
 *  syntax highlighting). The webview stops highlighting whole files at a few
 *  thousand lines anyway, so bigger files are sent as hunks only instead of
 *  shipping megabytes over IPC. */
export const MAX_DIFF_CONTENT_BYTES = 2 * 1024 * 1024;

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
const DIFF_OUTPUT_FLAGS = ['--no-color', '--no-ext-diff', '--no-textconv', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/'];

/** Room per blob in `cat-file --batch` output beyond its spec and content:
 *  the type, size and separators of its header line, and the trailing newline. */
const BLOB_HEADER_SLACK = 64;

/** Max working-tree reads (or `git show` fallbacks) for one diff at a time. */
const DIFF_CONTENT_CONCURRENCY = 8;
/** Commits a multi-commit selection reads at once (file lists, or one file's
 *  diffs); each file diff also reads file text 8 at a time. */
const MULTI_COMMIT_CONCURRENCY = 3;
/** Starts each commit's record in {@link GitDiff.fileDiffBatch}: control bytes
 *  no diff line begins with together. */
const FILE_DIFF_RECORD = '\x01\x02\x03';

type FileContentSource =
  | { kind: 'empty' }
  | { kind: 'ref'; ref: string }
  | { kind: 'working' };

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

/**
 * Parse `git diff --name-status -z`: renames and copies expose the new path
 * and `oldPath`. NUL-separated, because without -z git C-quotes a path with
 * `"`, `\\`, a tab or a newline in it (core.quotePath only covers non-ASCII),
 * and the quoted name no longer names the file.
 */
export function parseNameStatus(raw: string): ChangedFile[] {
  const tokens = raw.split('\0');
  const out: ChangedFile[] = [];
  for (let i = 0; i < tokens.length;) {
    const field = tokens[i].trim();
    if (!field) { i++; continue; }
    const status = field.charAt(0);
    // Renames/copies: `R<score>\0<old>\0<new>`.
    if (status === 'R' || status === 'C') {
      out.push({ path: tokens[i + 2] ?? '', status, oldPath: tokens[i + 1] ?? '' });
      i += 3;
    } else {
      out.push({ path: tokens[i + 1] ?? '', status });
      i += 2;
    }
  }
  return out.filter(f => f.path !== '');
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
 * included), two refs, a ref and the working tree, and several commits at once. Each
 * diff carries both sides' full text when it is small enough.
 */
export class GitDiff {
  constructor(private readonly git: DiffGitHost) {}

  /** The object name `git cat-file`/`git show` reads one side from; null for a side not in git. */
  private blobSpec(source: FileContentSource, file: string): string | null {
    if (source.kind === 'ref') return `${source.ref}:${file}`;
    return null;
  }

  /**
   * Text of many blobs from one `git cat-file --batch`, instead of a `git show`
   * per file and side. A missing object (the absent side of an added or deleted
   * file) reads as '', a blob over {@link MAX_DIFF_CONTENT_BYTES} as null. A
   * spec with a line break can't go through the line protocol and is left out:
   * {@link readFileContent} reads it on its own.
   */
  private async readBlobs(specs: string[]): Promise<Map<string, string | null>> {
    const batch = [...new Set(specs)].filter(spec => !/[\r\n]/.test(spec));
    const blobs = new Map<string, string | null>();
    if (batch.length === 0) return blobs;
    // latin1: one char per byte, so blob sizes index the output directly.
    // --batch prints every blob in full, oversized ones too: cap the output
    // at what blobs within the limit can fill, so one huge file stops git
    // early instead of streaming up to the default buffer only to be dropped.
    const read = (list: string[]) => this.git.exec(['cat-file', '--batch'], {
      stdin: list.join('\n') + '\n',
      decode: 'binary',
      maxBufferBytes: list.reduce((n, spec) => n + MAX_DIFF_CONTENT_BYTES + spec.length + BLOB_HEADER_SLACK, 0),
    });
    let list = batch;
    let raw: string;
    try {
      raw = await read(list);
    } catch {
      // A blob far over the cap stopped the read. Size them all with one more
      // call, set the oversized and the missing aside, and read the rest, so
      // one big file doesn't send every other side to a `git show` of its own.
      try {
        list = await this.blobsWithinCap(batch, blobs);
        if (list.length === 0) return blobs;
        raw = await read(list);
      } catch {
        return blobs; // each side then falls back to its own (size-capped) read
      }
    }
    let pos = 0;
    for (const spec of list) {
      const eol = raw.indexOf('\n', pos);
      if (eol < 0) break;
      // A found object is `<oid> <type> <size>`. Anything else (`<spec> missing`,
      // `<spec> ambiguous`) has no body, and its spec may hold spaces, so it is
      // told apart by shape rather than by counting fields.
      const header = CAT_FILE_FOUND_RE.exec(raw.slice(pos, eol));
      pos = eol + 1;
      if (!header) { blobs.set(spec, ''); continue; }
      const size = Number(header[2]);
      const body = raw.slice(pos, pos + size);
      pos += size + 1;
      if (header[1] !== 'blob') blobs.set(spec, '');
      else if (size > MAX_DIFF_CONTENT_BYTES) blobs.set(spec, null);
      else blobs.set(spec, decodeContent(Buffer.from(body, 'latin1'), this.git.fallbackEncoding()));
    }
    return blobs;
  }

  /** The specs in `batch` whose blob fits {@link MAX_DIFF_CONTENT_BYTES}, by
   *  `cat-file --batch-check`; the others get their result in `blobs` (null
   *  for an oversized blob, '' for a missing object or a non-blob). */
  private async blobsWithinCap(batch: string[], blobs: Map<string, string | null>): Promise<string[]> {
    const raw = await this.git.exec(['cat-file', '--batch-check'], { stdin: batch.join('\n') + '\n' });
    const found = parseBatchCheck(raw, batch.length);
    const small: string[] = [];
    batch.forEach((spec, i) => {
      const object = found[i];
      if (!object || object.type !== 'blob') blobs.set(spec, '');
      else if (object.size > MAX_DIFF_CONTENT_BYTES) blobs.set(spec, null);
      else small.push(spec);
    });
    return small;
  }

  /** File text for one side of a diff; null when it is larger than
   *  {@link MAX_DIFF_CONTENT_BYTES} (the diff is then sent without content). */
  private async readFileContent(source: FileContentSource, file: string, blobs: Map<string, string | null>): Promise<string | null> {
    try {
      if (source.kind === 'empty') return '';
      if (source.kind === 'working') {
        const { repoHost } = this.git;
        const full = repoHost.path.join(this.git.repoPath, file);
        const info = await repoHost.lstat(full);
        // Gone since git listed it: that side is empty.
        if (!info) return '';
        // git diffs a symlink as the path it holds, not the file it leads to.
        if (info.isSymbolicLink) return await repoHost.readLink(full);
        if (info.size > MAX_DIFF_CONTENT_BYTES) return null;
        return decodeContent(await repoHost.readFile(full), this.git.fallbackEncoding());
      }
      const spec = this.blobSpec(source, file)!;
      const batched = blobs.get(spec);
      if (batched !== undefined) return batched;
      return await this.git.exec(['show', spec], { decode: 'content', maxBufferBytes: MAX_DIFF_CONTENT_BYTES });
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
    for (const source of [oldSource, newSource]) {
      if (source.kind === 'ref') this.git.assertSafeRef(source.ref, 'read file content');
    }
    const sides = diffs.filter(diff => !diff.isBinary).map(diff => {
      const oldPath = diff.oldFile ?? diff.file;
      const newPath = diff.newFile ?? diff.file;
      this.git.assertSafePath(oldPath, 'read file content');
      this.git.assertSafePath(newPath, 'read file content');
      return { diff, oldPath, newPath };
    });
    const blobs = await this.readBlobs(sides.flatMap(({ oldPath, newPath }) =>
      [this.blobSpec(oldSource, oldPath), this.blobSpec(newSource, newPath)].filter((spec): spec is string => spec !== null)));
    const withContent = new Map(await mapLimit(sides, DIFF_CONTENT_CONCURRENCY, async ({ diff, oldPath, newPath }) => {
      const [oldText, newText] = await Promise.all([
        this.readFileContent(oldSource, oldPath, blobs),
        this.readFileContent(newSource, newPath, blobs),
      ]);
      const result: DiffData = oldText === null || newText === null
        ? diff
        : { ...diff, content: { oldText, newText, oldPath, newPath } };
      return [diff, result] as const;
    }));
    return diffs.map(diff => withContent.get(diff) ?? diff);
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
    return this.attachDiffContent(parseDiff(raw), { kind: 'ref', ref: ref1 }, { kind: 'ref', ref: ref2 });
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

  private mergeNameStatus(
    lists: Array<ChangedFile[]>,
  ): ChangedFile[] {
    const priority: Record<string, number> = { R: 5, C: 4, A: 3, D: 2, M: 1 };
    const merged = new Map<string, ChangedFile>();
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
  private async stashMatcher(): Promise<(hash: string) => boolean> {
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
    return this.mergeNameStatus([tracked, untracked]);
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
    path: string; status: string; oldPath?: string; leftRef: string; rightRef: string;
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
    return this.attachDiffContent(result.parsed, result.oldSource, result.newSource);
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
    const tracked = await this.attachDiffContent(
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
      untracked = await this.attachDiffContent(
        parseDiff(await this.git.exec(untrackedArgs, { decode: 'content' })),
        { kind: 'empty' },
        { kind: 'ref', ref: parents[2] },
      );
    }

    return untracked;
  }

  /**
   * The changed files of a 3+ commit selection (`hashes` newest first): the
   * union of their file lists, each with the commits that changed it. Diffs
   * are read per file when it is opened ({@link multiCommitFileSections}),
   * like a two-commit compare: reading every commit's whole diff with both
   * sides' text up front could move hundreds of MB for a large selection.
   */
  async multiCommitFiles(hashes: string[]): Promise<MultiCommitFile[]> {
    if (hashes.length === 0) throw new GitError('multiCommitFiles requires at least one commit', null, []);
    for (const h of hashes) this.git.assertSafeRef(h, 'diff');
    const batch = await this.commitFilesBatch(hashes);
    // A stash, or a commit the batch didn't list, is read on its own.
    const perCommit = await mapLimit(hashes, MULTI_COMMIT_CONCURRENCY, async commit =>
      ({ commit, files: batch.get(commit) ?? await this.showCommitFiles(commit) }));
    const merged = this.mergeNameStatus(perCommit.map(p => p.files));
    const commitsByPath = new Map<string, MultiCommitFile['commits']>();
    for (const { commit, files } of perCommit) {
      for (const f of files) {
        let list = commitsByPath.get(f.path);
        if (!list) commitsByPath.set(f.path, list = []);
        list.push(f.oldPath && f.oldPath !== f.path ? { commit, oldPath: f.oldPath } : { commit });
      }
    }
    return merged.map(f => ({ ...f, commits: commitsByPath.get(f.path) ?? [] }));
  }

  /**
   * The changed files of each commit in `hashes`, in one `git log` instead of
   * a git call or two per commit (a large selection ran thousands): like
   * {@link showCommitFiles}, against the first parent and a root against the
   * empty tree. Stashes are left out (their files need their other parents),
   * as is every commit when the call fails (e.g. a git without
   * `--diff-merges`): the caller reads those one by one.
   */
  private async commitFilesBatch(hashes: string[]): Promise<Map<string, ChangedFile[]>> {
    const out = new Map<string, ChangedFile[]>();
    let raw: string;
    try {
      const isStash = await this.stashMatcher();
      const plain = hashes.filter(h => !isStash(h));
      if (plain.length === 0) return out;
      raw = await this.git.exec(
        ['log', '--no-walk=unsorted', '--stdin', '--root', '--diff-merges=first-parent', '--name-status', '-z', '--no-color', '--format=%x01%H', '--'],
        { stdin: plain.join('\n') + '\n' },
      );
    } catch {
      // Expected on an old git; the per-commit path reports any real error.
      return out;
    }
    // Each record: \x01<hash>\0, then its name-status tokens.
    for (const record of raw.split('\x01')) {
      const nul = record.indexOf('\0');
      const hash = (nul < 0 ? record : record.slice(0, nul)).trim();
      if (hash) out.set(hash, nul < 0 ? [] : parseNameStatus(record.slice(nul + 1)));
    }
    return out;
  }

  /** `file`'s diff in each of `commits` (as {@link multiCommitFiles} listed
   *  them), in their order; a commit whose diff comes back empty is left out. */
  async multiCommitFileSections(
    file: string,
    commits: MultiCommitFileCommit[],
  ): Promise<Array<{ commit: string; diff: DiffData }>> {
    this.git.assertSafePath(file, 'diff');
    for (const { commit, oldPath } of commits) {
      this.git.assertSafeRef(commit, 'diff');
      if (oldPath) this.git.assertSafePath(oldPath, 'diff');
    }
    const batch = await this.fileDiffBatch(file, commits);
    const sections = await mapLimit(commits, MULTI_COMMIT_CONCURRENCY, async ({ commit, oldPath }) => {
      const hit = batch.get(commit);
      // The batch's pathspec holds every commit's old path: keep only this
      // commit's own file, so diffForFile can't fall back to another one.
      const own = (d: DiffData) => d.file === file || d.newFile === file;
      const diffs = hit
        ? await this.attachDiffContent(
          parseDiff(hit.raw).filter(own),
          hit.parent ? { kind: 'ref', ref: hit.parent } : { kind: 'empty' },
          { kind: 'ref', ref: commit },
        )
        : await this.showCommitDiff(commit, file, oldPath);
      const diff = diffForFile(diffs, file);
      return diff ? { commit, diff } : null;
    });
    return sections.filter((s): s is { commit: string; diff: DiffData } => s !== null);
  }

  /**
   * `file`'s diff in each of `commits`, in one `git log -p` instead of two to
   * four git calls per commit: against the first parent, a root against the
   * empty tree, as {@link showCommitDiff} does. The pathspec holds every old
   * path too, so a rename still pairs; another file a commit touched under
   * one of those names is dropped later by diffForFile. Stashes are left out
   * (their diff needs their other parents), as is every commit when the call
   * fails: the caller reads those one by one.
   */
  private async fileDiffBatch(
    file: string,
    commits: MultiCommitFileCommit[],
  ): Promise<Map<string, { raw: string; parent: string | null }>> {
    const out = new Map<string, { raw: string; parent: string | null }>();
    let raw: string;
    try {
      const isStash = await this.stashMatcher();
      const plain = commits.map(c => c.commit).filter(h => !isStash(h));
      if (plain.length === 0) return out;
      const paths = [...new Set([file, ...commits.map(c => c.oldPath).filter((p): p is string => !!p)])];
      raw = await this.git.exec(
        ['log', '--no-walk=unsorted', '--stdin', '--root', '--diff-merges=first-parent', '-p', ...DIFF_OUTPUT_FLAGS,
          `--format=${FILE_DIFF_RECORD}%H %P`, '--', ...literalPaths(paths)],
        { stdin: plain.join('\n') + '\n', decode: 'content' },
      );
    } catch {
      // Expected on an old git; the per-commit path reports any real error.
      return out;
    }
    for (const record of raw.split(FILE_DIFF_RECORD)) {
      const eol = record.indexOf('\n');
      const [hash, parent] = (eol < 0 ? record : record.slice(0, eol)).trim().split(' ');
      if (hash) out.set(hash, { raw: eol < 0 ? '' : record.slice(eol + 1), parent: parent || null });
    }
    return out;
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
    return this.attachDiffContent(parseDiff(raw), { kind: 'ref', ref: hash }, { kind: 'working' });
  }
}
