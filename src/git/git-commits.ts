import { isFullHash } from './commit-hash';
import type { GitHost } from './git-host';
import { literalPaths } from './pathspec';
import { GitError } from './git-error';
import type { ResetMode } from './types';

/** The git access GitCommits needs, provided by GitService. */
export interface CommitsGitHost extends Pick<GitHost, 'inTurn'> {
  exec(args: string[], options?: { stdin?: string; decode?: 'binary' }): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  assertSafePath(path: string, context: string): void;
}

/**
 * Commands that make or rewrite commits: cherry-pick, revert, fixup /
 * squash / amend! markers, amending HEAD, reset (and what it would drop),
 * staging a file, and exporting a commit as a patch.
 */
export class GitCommits {
  /** Of the commit last asked for: its files and their line counts both need them. */
  private lastParents: { hash: string; parents: string[] } | null = null;

  constructor(private readonly git: CommitsGitHost) {}

  /** Whether any of `hashes` is a merge commit, in one git call however many
   *  there are. False when git can't tell (an unknown hash): the command that
   *  follows reports that itself. */
  private async anyMergeCommit(hashes: string[]): Promise<boolean> {
    try {
      const raw = await this.git.exec(['rev-list', '--no-walk', '--min-parents=2', ...hashes, '--']);
      return raw.trim().length > 0;
    } catch {
      return false;
    }
  }

  /** A fetch can bring the parents of a commit that a shallow clone had none for. */
  forgetParents(): void {
    this.lastParents = null;
  }

  async commitParents(hash: string): Promise<string[]> {
    if (this.lastParents?.hash === hash) return this.lastParents.parents;
    try {
      const raw = await this.git.exec(['log', '-1', '--format=%P', hash, '--']);
      const parents = raw.trim().split(/\s+/).filter(Boolean);
      // A name can come to stand for another commit.
      if (isFullHash(hash)) this.lastParents = { hash, parents };
      return parents;
    } catch {
      return [];
    }
  }

  /**
   * What `reset <ref>` would do to the current branch's history:
   * `lost` = commits reachable from HEAD but not from ref (they leave the
   * branch and survive only in the reflog), `isAncestor` = ref is in HEAD's
   * history (a plain "undo the last N commits" reset).
   */
  async resetImpact(ref: string): Promise<{ lost: number; isAncestor: boolean }> {
    this.git.assertSafeRef(ref, 'reset');
    const raw = await this.git.exec(['rev-list', '--count', '--left-right', `HEAD...${ref}`, '--']);
    const [lost, gained] = raw.trim().split(/\s+/).map(n => parseInt(n, 10));
    return { lost: lost || 0, isAncestor: (gained || 0) === 0 };
  }

  async reset(ref: string, mode: ResetMode): Promise<void> {
    this.git.assertSafeRef(ref, 'reset');
    // `--`: a file named like the ref would make git refuse it as ambiguous.
    await this.git.exec(['reset', `--${mode}`, ref, '--']);
  }

  /**
   * Amend the last commit (HEAD). Folds whatever is currently staged into HEAD
   * (standard `git commit --amend`); unstaged changes are left untouched.
   * - keepMessage → `--no-edit` (reuse the existing message)
   * - otherwise the (required) message replaces it via `-m`
   * - resetDate → `--date=now` (author date to now)
   * - resetAuthor → `--reset-author` (author identity + date to the current user/now)
   * - only → `--only` (amend message/metadata only; do NOT fold staged changes in)
   */
  async amendCommit(options?: { message?: string; keepMessage?: boolean; resetDate?: boolean; resetAuthor?: boolean; only?: boolean }): Promise<void> {
    // --cleanup=whitespace: commit.cleanup=strip would drop lines starting with `#`.
    const args = ['commit', '--amend', '--cleanup=whitespace'];
    if (options?.only) {
      args.push('--only');
    }
    if (options?.keepMessage) {
      args.push('--no-edit');
    } else {
      const msg = (options?.message ?? '').trim();
      if (!msg) {
        throw new GitError('Commit message is required to amend', null, ['commit', '--amend']);
      }
      // A single -m value keeps embedded newlines verbatim (subject + body),
      // and spawn passes it as one argv entry so no shell escaping is needed.
      args.push('-m', msg);
    }
    if (options?.resetDate) {
      args.push('--date=now');
    }
    if (options?.resetAuthor) {
      args.push('--reset-author');
    }
    await this.git.exec(args);
  }

  async stageFile(filePath: string): Promise<void> {
    this.git.assertSafePath(filePath, 'add');
    // Several can be marked resolved in a row.
    await this.git.inTurn('stage', () => this.git.exec(['add', '--', ...literalPaths([filePath])]));
  }

  async cherryPick(hashes: string | string[], options?: { noCommit?: boolean }): Promise<void> {
    const list = Array.isArray(hashes) ? hashes : [hashes];
    for (const hash of list) {
      this.git.assertSafeRef(hash, 'cherry-pick');
    }
    const args = ['cherry-pick'];
    if (options?.noCommit) {
      args.push('--no-commit');
    }
    // git refuses to pick a merge commit unless a mainline is chosen; apply it
    // relative to its first parent, the same parent the conflict predictor
    // (`${commit}^`) and merge diffs use (#99). -m applies to the whole
    // sequence, and git (2.21+) accepts it on non-merge commits too, so a
    // mixed selection works. Pure non-merge picks keep the plain command.
    if (await this.anyMergeCommit(list)) {
      args.push('-m', '1');
    }
    // git applies the listed commits in order, so callers pass them oldest→newest.
    args.push(...list);
    await this.git.exec(args);
  }

  async revert(hash: string, options?: { noCommit?: boolean }): Promise<void> {
    this.git.assertSafeRef(hash, 'revert');
    const args = ['revert'];
    if (options?.noCommit) {
      args.push('--no-commit');
    }
    // `git revert` refuses merge commits unless a mainline is chosen. Undoing
    // the merge relative to its first parent is the standard semantics (the
    // same parent the conflict predictor and merge diffs use). Non-merge
    // commits must not get -m: git rejects a mainline on them.
    if (await this.anyMergeCommit([hash])) {
      args.push('-m', '1');
    }
    args.push(hash);
    await this.git.exec(args);
  }

  async commitFixup(hash: string): Promise<void> {
    this.git.assertSafeRef(hash, 'commit');
    await this.git.exec(['commit', '--fixup', hash]);
  }

  async commitSquash(hash: string): Promise<void> {
    this.git.assertSafeRef(hash, 'commit');
    await this.git.exec(['commit', '--squash', hash]);
  }

  /**
   * Records an `amend!` marker for `hash` — what `git commit --fixup=amend:<hash>`
   * makes, minus the editor: `amend! <target subject>`, a blank line, then the
   * new message. `rebase --autosquash` folds it in as `fixup -C`. With nothing
   * staged it is a message-only marker (git's `--fixup=reword:`).
   */
  async commitAmendFixup(hash: string, message: string): Promise<void> {
    this.git.assertSafeRef(hash, 'commit');
    const newMessage = message.trim();
    if (!newMessage) throw new Error('Commit message must not be empty');
    const [subjectRaw, stagedRaw] = await Promise.all([
      this.git.exec(['log', '-1', '--format=%s', hash, '--']),
      this.git.exec(['diff', '--cached', '--name-only']),
    ]);
    const subject = subjectRaw.trim();
    // `amend! ` with nothing after it is not a marker git (or our rebase
    // editor) recognises, so the commit would never fold into its target.
    if (!subject) throw new Error('Target commit has no subject to amend');
    const staged = stagedRaw.trim() !== '';
    // --cleanup=whitespace keeps lines starting with `#` (e.g. issue refs),
    // which the default cleanup would strip as comments.
    await this.git.exec(
      ['commit', '--cleanup=whitespace', ...(staged ? [] : ['--allow-empty']), '-F', '-'],
      { stdin: `amend! ${subject}\n\n${newMessage}\n` },
    );
  }

  /**
   * `git format-patch` for one commit, as a latin1 string (one char per byte)
   * so the caller can write it back with `Buffer.from(patch, 'latin1')` and
   * keep file content in any encoding byte-exact (#101).
   *
   * format-patch skips merges and would export the newest ordinary commit
   * behind one, so a merge is printed in the same mail format by `git show`,
   * against its first parent like every other view of it (#98). `show` doesn't
   * walk history either, so `paths` only narrow the diff.
   */
  async formatPatch(hash: string, paths?: string[]): Promise<string> {
    this.git.assertSafeRef(hash, 'format-patch');
    // Standard a/ b/ prefixes whatever diff.noprefix / diff.mnemonicPrefix say, so
    // the patch applies with the usual `git am` / `git apply -p1`.
    const prefixes = ['--src-prefix=a/', '--dst-prefix=b/'];
    const args = await this.anyMergeCommit([hash])
      ? ['show', '--format=email', '-m', '--first-parent', '--patch', '--stat', '--binary',
        '--no-color', '--no-ext-diff', '--no-textconv', '--submodule=short', ...prefixes, hash]
      : ['format-patch', '-1', hash, '--stdout', ...prefixes];
    if (paths && paths.length > 0) {
      for (const p of paths) {
        this.git.assertSafePath(p, 'format-patch');
      }
      args.push('--', ...literalPaths(paths));
    }
    return this.git.exec(args, { decode: 'binary' });
  }
}
