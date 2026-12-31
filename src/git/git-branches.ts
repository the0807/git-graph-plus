import { GitError, RefusedError } from './git-error';
import { autostashArgs } from './autostash';
import type { RepoHost } from './repo-host';
import { headRef, HEADS_PREFIX, REMOTES_PREFIX, TAGS_PREFIX } from './ref-names';

/** The git access GitBranches needs, provided by GitService. */
export interface BranchesGitHost {
  readonly repoHost: RepoHost;
  exec(args: string[], options?: { stdin?: string }): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  getRemoteNames(): Promise<string[]>;
  gitDir(): Promise<string>;
  warn(what: string, err?: unknown): void;
}

/** What a checkout does with local changes in the way: throw them away
 *  (`--force`) or carry them over with a three-way merge (`--merge`). */
export interface CheckoutOptions { force?: boolean; merge?: boolean }

function checkoutArgs(options: CheckoutOptions | undefined): string[] {
  const args = ['checkout'];
  if (options?.force) args.push('--force');
  if (options?.merge) args.push('--merge');
  return args;
}

/** How git merge describes what it merges to `git fmt-merge-msg`. */
function mergeSource(ref: string, name: string): string {
  if (ref.startsWith(HEADS_PREFIX)) return `branch '${name}' of .`;
  if (ref.startsWith(REMOTES_PREFIX)) return `remote-tracking branch '${name}' of .`;
  return ref.startsWith(TAGS_PREFIX) ? `tag '${name}'` : `commit '${name}'`;
}

/**
 * Branch and tag commands: checking out, creating, renaming and deleting
 * branches and tags, merging (squash included), fast-forwarding a branch
 * that isn't checked out, and a plain rebase.
 */
export class GitBranches {
  constructor(private readonly git: BranchesGitHost) {}

  async checkout(ref: string, options?: CheckoutOptions): Promise<void> {
    this.git.assertSafeRef(ref, 'checkout');
    // `--`: a file named like the ref must not turn this into a path checkout.
    await this.git.exec([...checkoutArgs(options), ref, '--']);
  }

  /**
   * Check if a ref is a remote branch.
   */
  async isRemoteBranch(ref: string): Promise<boolean> {
    if (ref.startsWith(REMOTES_PREFIX)) return true;
    // Remote names may contain '/', so test every remote as a prefix.
    const remoteNames = await this.git.getRemoteNames();
    return remoteNames.some(r => ref.startsWith(r + '/') && ref.length > r.length + 1);
  }

  async createBranch(name: string, startPoint?: string): Promise<void> {
    this.git.assertSafeRef(name, 'branch');
    const args = ['branch', name];
    if (startPoint) {
      this.git.assertSafeRef(startPoint, 'branch');
      args.push(startPoint);
    }
    await this.git.exec(args);
  }

  async createAndCheckoutBranch(name: string, startPoint?: string, options?: CheckoutOptions): Promise<void> {
    this.git.assertSafeRef(name, 'checkout -b');
    const args = [...checkoutArgs(options), '-b', name];
    if (startPoint) {
      this.git.assertSafeRef(startPoint, 'checkout -b');
      if (await this.isRemoteBranch(startPoint)) {
        args.push('--track');
      }
      args.push(startPoint);
    }
    await this.git.exec(args);
  }

  async deleteBranch(name: string, force?: boolean): Promise<void> {
    this.git.assertSafeRef(name, 'branch -d');
    await this.git.exec(['branch', force ? '-D' : '-d', name]);
  }

  /** Refuses a branch that `deleteBranch` would keep without `force`. As git
   *  does, asks whether its upstream has all of it, else whether HEAD does. */
  async assertBranchMerged(name: string): Promise<void> {
    this.git.assertSafeRef(name, 'branch -d');
    const ref = headRef(name);
    const [upstream, track] = (await this.git.exec(['for-each-ref', '--format=%(upstream)%00%(upstream:track,nobracket)', ref])).trim().split('\0');
    const target = upstream && track !== 'gone' ? upstream : 'HEAD';
    const merged = await this.git.exec(['for-each-ref', `--merged=${target}`, '--format=%(refname)', ref]);
    if (!merged.trim()) throw new RefusedError('branch-unmerged', name);
  }

  async renameBranch(oldName: string, newName: string): Promise<void> {
    this.git.assertSafeRef(oldName, 'branch -m');
    this.git.assertSafeRef(newName, 'branch -m');
    await this.git.exec(['branch', '-m', oldName, newName]);
  }

  /**
   * The message `git merge --squash <source>` leaves in SQUASH_MSG: a
   * "Squashed commit of the following:" header and the incoming commits in
   * `git log` medium format. The flags pin the format against log.* config
   * (mailmap, signatures, decorations, date style) that git merge ignores.
   */
  async squashMergeMessage(source: string): Promise<string> {
    this.git.assertSafeRef(source, 'log');
    const log = await this.git.exec([
      'log', '--pretty=medium', '--no-decorate', '--no-abbrev-commit', '--no-mailmap',
      '--no-show-signature', '--no-notes', '--date=default', '--no-color',
      `HEAD..${source}`, '--',
    ]);
    return `Squashed commit of the following:\n\n${log}`;
  }

  /**
   * The message `git merge --no-ff <source>` gives its commit (without the
   * final newline), from the command git itself makes it with: it follows
   * merge.log and merge.suppressDest. Empty when HEAD already has the source.
   */
  async noFfMergeMessage(source: string): Promise<string> {
    this.git.assertSafeRef(source, 'merge');
    // Not peeled: an annotated tag's own message goes into the merge's.
    const hash = (await this.git.exec(['rev-parse', '--verify', source])).trim();
    const message = await this.git.exec(['-c', 'core.commentChar=#', 'fmt-merge-msg'], { stdin: `${hash}\t\t${mergeSource(source, await this.unambiguousName(source))}\n` });
    // With merge.log it also names the authors in comments, which git merge
    // adds only for an editor.
    return message.replace(/^(?:# By .*\n(?:# Via .*\n)?|# Via .*\n)(?=\* )/m, '').trimEnd();
  }

  /** A squash is refused over staged changes: its commit would take them in.
   *  'up-to-date' when a squash had nothing to bring in (the branch was
   *  already merged): git stages nothing, and `git commit` would fail with
   *  "nothing to commit". */
  async merge(branch: string, options?: { noFf?: boolean; ffOnly?: boolean; squash?: boolean; message?: string }): Promise<'merged' | 'up-to-date'> {
    this.git.assertSafeRef(branch, 'merge');
    if (options?.squash && await this.hasStagedChanges()) throw new RefusedError('staged-before-squash');
    const args = ['merge', await this.unambiguousName(branch)];
    if (options?.noFf) {
      args.push('--no-ff');
      if (options.message?.trim()) {
        // --cleanup=scissors keeps lines starting with `#`, whatever
        // commit.cleanup says. On a conflict it also marks where git's own
        // comments start, for GitOperation.continue(). --no-log: merge.log
        // would add the list of commits the edited message already has.
        args.push('--no-log', '--cleanup=scissors', '-m', options.message);
      }
    }
    if (options?.ffOnly) {
      args.push('--ff-only');
    }
    if (options?.squash) {
      // --ff: a `merge.ff` of false or only would make git refuse the squash.
      args.push('--ff', '--squash');
    }
    const squashMessage = options?.squash && options.message?.trim() ? options.message : null;
    // Marks where git's comments start on a conflict, as above.
    if (squashMessage) args.push('--cleanup=scissors');
    try {
      await this.git.exec(args);
    } catch (err) {
      if (squashMessage && await this.hasUnmergedFiles()) await this.keepSquashMessage(squashMessage);
      throw err;
    }
    if (options?.squash) {
      if (!(await this.hasStagedChanges())) return 'up-to-date';
      // Kept for when the commit fails (a hook, no identity).
      if (squashMessage) await this.keepSquashMessage(squashMessage);
      // Without a message, git's own SQUASH_MSG is used. --cleanup=whitespace:
      // commit.cleanup=strip would drop lines starting with `#`.
      await this.git.exec(['commit', '--cleanup=whitespace', ...(squashMessage ? ['-m', squashMessage] : ['--no-edit'])]);
    }
    return 'merged';
  }

  /** Put the user's message in place of the one git wrote for the squash
   *  (it ignores `-m` there), so whatever commits it later uses theirs. */
  private async keepSquashMessage(message: string): Promise<void> {
    const { repoHost } = this.git;
    try {
      await repoHost.writeFile(repoHost.path.join(await this.git.gitDir(), 'SQUASH_MSG'), `${message.trimEnd()}\n`);
    } catch (err) {
      // The squash itself goes on, with git's message at worst.
      this.git.warn('failed to keep the squash message', err);
    }
  }

  private async hasUnmergedFiles(): Promise<boolean> {
    return (await this.git.exec(['ls-files', '--unmerged']).catch(() => '')) !== '';
  }

  /** The shortest name git reads as the full ref `ref`: `feat`, or
   *  `heads/feat` when a tag is called that too. Git writes the name it is
   *  given into the merge commit and the reflog. Anything else as it is. */
  private async unambiguousName(ref: string): Promise<string> {
    if (!ref.startsWith('refs/')) return ref;
    const name = await this.git.exec(['for-each-ref', '--format=%(refname:short)', ref]);
    return name.trim() || ref;
  }

  private async hasStagedChanges(): Promise<boolean> {
    try {
      await this.git.exec(['diff', '--cached', '--quiet']);
      return false;
    } catch (err) {
      // --quiet exits 1 when there are differences.
      if (err instanceof GitError && err.exitCode === 1) return true;
      throw err;
    }
  }

  /** Fast-forward a local branch to a source ref WITHOUT checking it out, via a
   *  local refspec fetch (`git fetch . <src>:<local>`). Because no `+` is used,
   *  git rejects the update when it is not a fast-forward, so diverged local
   *  commits are never clobbered. Works offline against an already-fetched
   *  remote-tracking ref and leaves the working tree / current branch untouched.
   *  The destination is the branch's full ref: git expands a short one, so a
   *  branch named `tags/v1` would otherwise create the tag `v1`. Nor may the
   *  user's fetch.prune apply: with a short source it deletes local branches. */
  async fastForwardRef(localBranch: string, sourceRef: string): Promise<void> {
    this.git.assertSafeRef(localBranch, 'fast-forward');
    this.git.assertSafeRef(sourceRef, 'fast-forward');
    await this.git.exec(['fetch', '--no-prune', '.', `${sourceRef}:${headRef(localBranch)}`]);
  }

  async rebase(onto: string, options?: { autostash?: boolean }): Promise<void> {
    this.git.assertSafeRef(onto, 'rebase');
    const args = ['rebase', ...autostashArgs(options?.autostash), await this.unambiguousName(onto)];
    await this.git.exec(args);
  }

  async createTag(name: string, ref?: string, message?: string): Promise<void> {
    this.git.assertSafeRef(name, 'tag');
    if (ref) this.git.assertSafeRef(ref, 'tag');
    const args = ['tag'];
    if (message) {
      // --cleanup=whitespace keeps lines starting with `#` (a heading, an issue
      // ref), which `git tag` strips as comments even from -m.
      args.push('-a', '--cleanup=whitespace', name, '-m', message);
    } else {
      // --no-sign: tag.gpgSign would turn this into a signed, annotated tag,
      // which needs a message and fails without one.
      args.push('--no-sign', name);
    }
    if (ref) {
      args.push(ref);
    }
    await this.git.exec(args);
  }

  async deleteTag(name: string): Promise<void> {
    this.git.assertSafeRef(name, 'tag -d');
    await this.git.exec(['tag', '-d', name]);
  }
}
