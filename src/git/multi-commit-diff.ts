import { mapLimit } from '../utils/map-limit';
import type { DiffContent } from './diff-content';
import { mergeNameStatus, parseDiff, parseNameStatus, parseNumstat } from './diff-parser';
import { DIFF_OUTPUT_FLAGS, diffForFile, type DiffGitHost, type GitDiff } from './git-diff';
import { GitError } from './git-error';
import { sumLines, type LineCounts } from './line-counts';
import { literalPaths } from './pathspec';
import type { DiffData, FileLines, MultiCommitFile, MultiCommitFileCommit } from './types';

/** Commits a multi-commit selection reads at once (file lists, or one file's
 *  diffs); each file diff also reads file text 8 at a time. */
const MULTI_COMMIT_CONCURRENCY = 3;
/** Starts each commit's record in {@link MultiCommitDiff.fileDiffBatch}: control bytes
 *  no diff line begins with together. */
const FILE_DIFF_RECORD = '\x01\x02\x03';

/** The changed files and diffs of several commits at once. */
export class MultiCommitDiff {
  constructor(
    private readonly git: DiffGitHost,
    private readonly commits: Pick<GitDiff, 'showCommitFiles' | 'showCommitDiff' | 'stashMatcher'>,
    private readonly content: DiffContent,
    private readonly lines: Pick<LineCounts, 'commitLines'>,
  ) {}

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
    const batch = await this.changesBatch(hashes, '--name-status', parseNameStatus);
    // A stash, or a commit the batch didn't list, is read on its own.
    const perCommit = await mapLimit(hashes, MULTI_COMMIT_CONCURRENCY, async commit =>
      ({ commit, files: batch.get(commit) ?? await this.commits.showCommitFiles(commit) }));
    const merged = mergeNameStatus(perCommit.map(p => p.files));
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

  /** The lines each file of {@link multiCommitFiles} gained and lost, all
   *  commits taken together: a line changed twice counts twice. */
  async multiCommitLines(hashes: string[]): Promise<FileLines[]> {
    for (const h of hashes) this.git.assertSafeRef(h, 'diff');
    const batch = await this.changesBatch(hashes, '--numstat', parseNumstat);
    return sumLines(await mapLimit(hashes, MULTI_COMMIT_CONCURRENCY, async commit => batch.get(commit) ?? this.lines.commitLines(commit)));
  }

  /**
   * The changed files of each commit in `hashes`, or their lines, in one `git log` instead of
   * a git call or two per commit (a large selection ran thousands): like
   * {@link GitDiff.showCommitFiles}, against the first parent and a root against the
   * empty tree. Stashes are left out (their files need their other parents),
   * as is every commit when the call fails (e.g. a git without
   * `--diff-merges`): the caller reads those one by one.
   */
  private async changesBatch<T>(hashes: string[], format: '--name-status' | '--numstat', parse: (raw: string) => T[]): Promise<Map<string, T[]>> {
    const out = new Map<string, T[]>();
    let raw: string;
    try {
      const isStash = await this.commits.stashMatcher();
      const plain = hashes.filter(h => !isStash(h));
      if (plain.length === 0) return out;
      raw = await this.git.exec(
        ['log', '--no-walk=unsorted', '--stdin', '--root', '--diff-merges=first-parent', format, '-z', '--no-color', '--no-ext-diff', '--no-textconv', '--format=%x01%H', '--'],
        { stdin: plain.join('\n') + '\n' },
      );
    } catch {
      // Expected on an old git; the per-commit path reports any real error.
      return out;
    }
    // Each record: \x01<hash>\0, then what `format` lists.
    for (const record of raw.split('\x01')) {
      const nul = record.indexOf('\0');
      const hash = (nul < 0 ? record : record.slice(0, nul)).trim();
      if (hash) out.set(hash, nul < 0 ? [] : parse(record.slice(nul + 1)));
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
        ? await this.content.attach(
          parseDiff(hit.raw).filter(own),
          hit.parent ? { kind: 'ref', ref: hit.parent } : { kind: 'empty' },
          { kind: 'ref', ref: commit },
        )
        : await this.commits.showCommitDiff(commit, file, oldPath);
      const diff = diffForFile(diffs, file);
      return diff ? { commit, diff } : null;
    });
    return sections.filter((s): s is { commit: string; diff: DiffData } => s !== null);
  }

  /**
   * `file`'s diff in each of `commits`, in one `git log -p` instead of two to
   * four git calls per commit: against the first parent, a root against the
   * empty tree, as {@link GitDiff.showCommitDiff} does. The pathspec holds every old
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
      const isStash = await this.commits.stashMatcher();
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
}
