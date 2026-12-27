import { readConfigValue } from './config-value';
import { gitVersionAtLeast, type GitVersion } from './git-binary';
import { GitError, NoPushRemoteError, type NoPushRemoteReason } from './git-error';
import type { RepoHost } from './repo-host';
import type { BranchInfo, ForceMode } from './types';
import { headRef, tagRef } from './ref-names';

/** First git with `--force-if-includes`. */
const FORCE_IF_INCLUDES_GIT: GitVersion = [2, 30, 0];

/**
 * The flags for a force push. With a lease, `--force-if-includes` too (git
 * 2.30+), as git recommends: a lease without an expected value checks the
 * remote-tracking ref, which a background fetch (VS Code's autofetch) keeps
 * up to date, so on its own it would overwrite commits the user never saw.
 */
async function forceFlags(host: RepoHost, force: ForceMode | undefined): Promise<string[]> {
  if (force === 'force') return ['--force'];
  if (force !== 'with-lease') return [];
  const version = await host.gitVersion();
  return version && gitVersionAtLeast(version, FORCE_IF_INCLUDES_GIT)
    ? ['--force-with-lease', '--force-if-includes']
    : ['--force-with-lease'];
}

/** A push that needs the default remote: done, or skipped and why. */
export type PushOutcome = { pushed: true } | { pushed: false; reason: NoPushRemoteReason };

/** For a push the user asked for: a push that had nowhere to go becomes the
 *  error that says why. */
export function assertPushed(outcome: PushOutcome): void {
  if (!outcome.pushed) throw new NoPushRemoteError(outcome.reason);
}

/** What a remote answers to deleting a ref that was never pushed to it, which
 *  is already the wanted end state. */
function isMissingRemoteRef(err: GitError): boolean {
  return /remote ref does not exist/i.test(err.stderr);
}

/** The git access GitPush needs, provided by GitService. */
export interface PushGitHost {
  readonly repoHost: RepoHost;
  exec(args: string[]): Promise<string>;
  /** A network command: retried once after the user signs in. */
  execWithAuthRetry(args: string[], remote?: string): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  branches(): Promise<BranchInfo[]>;
  getRemoteNames(): Promise<string[]>;
}

/**
 * Pushing: a branch to a named remote, the current branch to its upstream
 * (or the default remote), a branch only up to a commit, publishing a new
 * branch, and pushing or deleting tags and remote branches. Picks the push
 * remote the way git does, and reports when there is none to pick instead of
 * guessing.
 */
export class GitPush {
  constructor(private readonly git: PushGitHost) {}

  async push(remote?: string, branch?: string, options?: { force?: ForceMode; setUpstream?: boolean }): Promise<string> {
    const args = ['push', ...await forceFlags(this.git.repoHost, options?.force)];
    if (options?.setUpstream) {
      args.push('-u');
    }
    if (remote) {
      this.git.assertSafeRef(remote, 'push');
      args.push(remote);
      if (branch) {
        this.git.assertSafeRef(branch, 'push');
        // Use full refspec to avoid ambiguity when tag and branch names collide
        args.push(headRef(branch));
      }
    }
    return this.git.execWithAuthRetry(args, remote);
  }

  /**
   * Pushes the current branch, used by the PushModal (which sends no
   * remote/branch when it detects an upstream) and by "push after
   * rebase/merge/…" follow-up actions. Mirrors the PushModal convention: when
   * the branch has an upstream we push with no remote/refspec (git resolves it
   * from the upstream); when it doesn't, we set upstream (-u) on the default
   * remote (see defaultPushRemote). Without one the push is skipped. A branch
   * that tracks a local one goes to the default remote too, and keeps its upstream.
   *
   * `git branch -m old new` keeps the upstream config pointing at the old
   * branch (`branch.new.merge = refs/heads/old`), so a bare `git push` fails
   * with "The upstream branch of your current branch does not match". In that
   * case publish the renamed branch under its real name and retarget the
   * upstream (-u), which also makes later bare pushes work.
   */
  async pushCurrentBranch(options?: { force?: ForceMode }): Promise<PushOutcome> {
    const current = (await this.git.branches()).find(b => b.current);
    if (!current) {
      throw new GitError('No current branch to push (detached HEAD)', null, []);
    }
    if (current.upstream) {
      const renamedRemote = await this.renamedUpstreamRemote(current.name);
      if (renamedRemote) {
        await this.push(renamedRemote, current.name, { force: options?.force, setUpstream: true });
        return { pushed: true };
      }
      if (current.upstreamIsLocal && !await this.upstreamTarget(current.name)) return this.pushToDefaultRemote(current.name, { force: options?.force });
      await this.push(undefined, undefined, { force: options?.force });
      return { pushed: true };
    }
    return this.pushToDefaultRemote(current.name, { force: options?.force, setUpstream: true });
  }

  private async pushToDefaultRemote(branch: string, options: { force?: ForceMode; setUpstream?: boolean }): Promise<PushOutcome> {
    const target = await this.defaultPushRemote();
    if ('reason' in target) return { pushed: false, reason: target.reason };
    await this.push(target.remote, branch, options);
    return { pushed: true };
  }

  /**
   * When a bare `git push` of `branch` would be refused because its upstream
   * ref is named differently (e.g. after `git branch -m`, #97), returns the
   * upstream's remote so the caller can publish under the local name instead.
   * Returns null when a bare push is fine:
   * - the upstream ref has the same name;
   * - the upstream is a local branch, which is no place to push to (upstreamTarget);
   * - the branch is pushed to another remote than its upstream's (a fork, see
   *   remote.pushDefault): git then pushes it there under its own name;
   * - `push.default` is anything but `simple` (or unset): `upstream`/`tracking`
   *   push to the differently named upstream on purpose, and the rest
   *   (`current`/`matching`/`nothing`) never check the upstream name.
   * Remote and ref come from git (`%(upstream:remotename)`/`remoteref`), not
   * from splitting `origin/x`, since remote names may contain '/'.
   */
  private async renamedUpstreamRemote(branch: string): Promise<string | null> {
    const pushDefault = await readConfigValue(this.git, 'push.default');
    if (pushDefault && pushDefault !== 'simple') return null;
    const up = await this.upstreamOf(branch);
    if (!up || up.remote === '.' || up.pushRemote !== up.remote) return null;
    return up.remoteRef === headRef(branch) ? null : up.remote;
  }

  /** The upstream remote and ref of a local branch, and the remote git pushes
   *  the branch to (the same one unless config says otherwise), or null when
   *  it has no upstream. */
  private async upstreamOf(branch: string): Promise<{ remote: string; remoteRef: string; pushRemote: string } | null> {
    const out = (await this.git.exec(
      ['for-each-ref', '--format=%(upstream:remotename)%00%(upstream:remoteref)%00%(push:remotename)', headRef(branch)],
    ).catch(() => '')).trim();
    const [remote, remoteRef, pushRemote] = out.split('\0');
    return remote && remoteRef ? { remote, remoteRef, pushRemote: pushRemote || remote } : null;
  }

  /**
   * Pushes the current branch, or `branch`, only up to `hash` (which it has),
   * leaving the later commits local: `git push <remote> <hash>:<ref>`.
   * With `remote` the target is `<remote>/<branch>`. Without it the
   * target is the upstream, the way a plain push of the branch would resolve it
   * (a renamed branch goes to its own name, see renamedUpstreamRemote, and so
   * does one pushed to another remote than its upstream's), or the default
   * remote when there is no upstream.
   * git ignores -u for a commit: the caller sets the upstream afterwards.
   */
  async pushCommit(hash: string, remote?: string, options?: { force?: ForceMode; branch?: string }): Promise<PushOutcome> {
    this.git.assertSafeRef(hash, 'push');
    const branches = await this.git.branches();
    const pushed = branches.find(b => !b.remote && (options?.branch ? b.name === options.branch : b.current));
    if (!pushed && options?.branch) throw new GitError(`No local branch '${options.branch}' to push`, null, []);
    if (!pushed) {
      throw new GitError('No current branch to push (detached HEAD)', null, []);
    }
    let targetRemote = remote;
    let targetRef = headRef(pushed.name);
    if (!targetRemote && pushed.upstream) {
      const target = await this.upstreamTarget(pushed.name);
      if (target) ({ remote: targetRemote, ref: targetRef } = target);
    }
    if (!targetRemote) {
      const fallback = await this.defaultPushRemote();
      if ('reason' in fallback) return { pushed: false, reason: fallback.reason };
      targetRemote = fallback.remote;
    }
    this.git.assertSafeRef(targetRemote, 'push');
    const args = ['push', ...await forceFlags(this.git.repoHost, options?.force), targetRemote, `${hash}:${targetRef}`];
    await this.git.execWithAuthRetry(args, targetRemote);
    return { pushed: true };
  }

  /** Where a plain push sends a branch that has an upstream: to the upstream,
   *  or under its own name after a rename or when config picks another remote.
   *  Null for a local branch as upstream (remote `.`): a push there would move
   *  that branch and send nothing. */
  private async upstreamTarget(branch: string): Promise<{ remote: string; ref: string } | null> {
    const up = await this.upstreamOf(branch);
    if (!up || up.pushRemote === '.') return null;
    const ownName = up.pushRemote !== up.remote || await this.renamedUpstreamRemote(branch) !== null;
    return { remote: up.pushRemote, ref: ownName ? headRef(branch) : up.remoteRef };
  }

  /**
   * Pushes any local branch the way pushCurrentBranch does the checked-out one:
   * a bare push only takes that one, so the target is spelled out here.
   */
  async pushBranch(name: string, options?: { force?: ForceMode }): Promise<PushOutcome> {
    this.git.assertSafeRef(name, 'push');
    const renamedRemote = await this.renamedUpstreamRemote(name);
    if (renamedRemote) {
      await this.push(renamedRemote, name, { force: options?.force, setUpstream: true });
      return { pushed: true };
    }
    const target = await this.upstreamTarget(name);
    if (!target) {
      const hasUpstream = await this.upstreamOf(name) !== null;
      return this.pushToDefaultRemote(name, { force: options?.force, setUpstream: !hasUpstream });
    }
    const args = ['push', ...await forceFlags(this.git.repoHost, options?.force), target.remote, `${headRef(name)}:${target.ref}`];
    await this.git.execWithAuthRetry(args, target.remote);
    return { pushed: true };
  }

  /**
   * Publishes a specific branch with -u to `remote`, else the default one, used
   * by the "publish to remote" follow-up when creating a branch. Works whether or not
   * the branch is currently checked out. Skipped when no remotes are configured.
   */
  async publishBranch(name: string, remote?: string): Promise<PushOutcome> {
    this.git.assertSafeRef(name, 'push -u');
    const target = remote ? { remote } : await this.defaultPushRemote();
    if ('reason' in target) return { pushed: false, reason: target.reason };
    await this.push(target.remote, name, { setUpstream: true });
    return { pushed: true };
  }

  /**
   * The remote to push to when none is named: the one config picks, in git's
   * order (`branch.<current>.pushRemote`, `remote.pushDefault`,
   * `branch.<current>.remote`), else the repo's only remote. With several
   * remotes and no config, `ambiguous-remote`: git would fall back to
   * `origin`, but whether that is the fork or the upstream is the user's call.
   */
  private async defaultPushRemote(): Promise<{ remote: string } | { reason: NoPushRemoteReason }> {
    // Usually cached; a repo without remotes needs no further git calls.
    const remotes = await this.git.getRemoteNames();
    if (remotes.length === 0) {
      return { reason: 'no-remote' };
    }
    const [branch, pushDefault] = await Promise.all([
      this.git.exec(['symbolic-ref', '--short', '-q', 'HEAD']).then(out => out.trim(), () => ''),
      readConfigValue(this.git, 'remote.pushDefault'),
    ]);
    const [branchPushRemote, branchRemote] = branch
      ? await Promise.all([readConfigValue(this.git, `branch.${branch}.pushRemote`), readConfigValue(this.git, `branch.${branch}.remote`)])
      : [null, null];
    // A candidate may be a URL or '.' (the local repo); only a named remote counts.
    const configured = [branchPushRemote, pushDefault, branchRemote].find(c => c && remotes.includes(c));
    if (configured) return { remote: configured };
    return remotes.length === 1 ? { remote: remotes[0] } : { reason: 'ambiguous-remote' };
  }

  /** `remote`, or the default push remote; throws when the repo has none. */
  async remoteOr(remote: string | undefined, context: string): Promise<string> {
    if (remote) {
      this.git.assertSafeRef(remote, context);
      return remote;
    }
    const target = await this.defaultPushRemote();
    if ('reason' in target) throw new NoPushRemoteError(target.reason);
    return target.remote;
  }

  async pushTag(name: string, remote?: string): Promise<string> {
    this.git.assertSafeRef(name, 'push refs/tags');
    const r = await this.remoteOr(remote, 'push refs/tags');
    return this.git.execWithAuthRetry(['push', r, tagRef(name)], r);
  }

  async pushTagToAllRemotes(name: string): Promise<void> {
    this.git.assertSafeRef(name, 'push refs/tags');
    await this.onEveryRemote(r => this.git.execWithAuthRetry(['push', r, tagRef(name)], r), 'push tag to');
  }

  /**
   * Runs `run` for every remote, one after another. A failing remote doesn't
   * stop the rest: their errors are thrown together once all were tried, so
   * one bad remote can't block the others or hide their errors. `alreadyDone`
   * names failures that mean the remote is already in the wanted state.
   */
  private async onEveryRemote(
    run: (remote: string) => Promise<unknown>,
    action: string,
    alreadyDone?: (err: GitError) => boolean,
  ): Promise<void> {
    const errors: unknown[] = [];
    for (const r of await this.git.getRemoteNames()) {
      try {
        await run(r);
      } catch (err) {
        if (alreadyDone && err instanceof GitError && alreadyDone(err)) continue;
        errors.push(err);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, `Failed to ${action} ${errors.length} remotes`);
  }

  async pushAllTags(remote?: string): Promise<string> {
    const r = await this.remoteOr(remote, 'push --tags');
    return this.git.execWithAuthRetry(['push', r, '--tags'], r);
  }

  async deleteRemoteBranch(name: string, remote?: string): Promise<string> {
    this.git.assertSafeRef(name, 'push --delete');
    const r = await this.remoteOr(remote, 'push --delete');
    // The full ref, as push() uses: a bare name also matching a tag on the
    // remote fails with "matches more than one".
    return this.git.execWithAuthRetry(['push', r, '--delete', headRef(name)], r);
  }

  /** `missingOk`: a remote that doesn't have the tag is no failure. */
  async deleteRemoteTag(name: string, remote?: string, options?: { missingOk?: boolean }): Promise<void> {
    this.git.assertSafeRef(name, 'push :refs/tags');
    const r = await this.remoteOr(remote, 'push :refs/tags');
    try {
      await this.git.execWithAuthRetry(['push', r, `:${tagRef(name)}`], r);
    } catch (err) {
      if (!(options?.missingOk && err instanceof GitError && isMissingRemoteRef(err))) throw err;
    }
  }

  async deleteTagFromAllRemotes(name: string): Promise<void> {
    this.git.assertSafeRef(name, 'push :refs/tags');
    await this.onEveryRemote(
      r => this.git.execWithAuthRetry(['push', r, `:${tagRef(name)}`], r),
      'delete tag from',
      isMissingRemoteRef,
    );
  }
}
