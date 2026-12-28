import { autostashArgs } from './autostash';
import { GitError, RefusedError } from './git-error';
import { hasControlChars } from './control-chars';
import { readConfigValue } from './config-value';
import { parseRemoteHost } from './commit-link-rules';
import type { ExecOptions } from './git-host';
import { headRef, remoteBranchRef } from './ref-names';
import { readTagClashes } from './tag-clash';
import type { TagSync } from './tag-sync';
import type { BranchInfo } from './types';
import { mainRemote, trackedOnRemote } from './upstream-ref';

/** Makes git fail where it would ask for a login: the user pressed nothing
 *  that would explain a prompt. */
const NEVER_ASK = {
  args: ['-c', 'credential.interactive=never'],
  // Empty, not unset: git then asks no program, whatever core.askPass says.
  env: { GIT_ASKPASS: '', SSH_ASKPASS: '', GCM_INTERACTIVE: 'never' },
};

/** The git access GitRemotes needs, provided by GitService. */
export interface RemotesGitHost {
  exec(args: string[], options?: ExecOptions): Promise<string>;
  /** A network command: retried once after the user signs in. */
  execWithAuthRetry(args: string[], remote?: string): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  /** Drop the cached remote names after adding or removing a remote. */
  invalidateRemoteNames(): void;
  branches(): Promise<BranchInfo[]>;
  getRemoteNames(): Promise<string[]>;
  longTimeoutMs(): number;
}

/**
 * Remotes: fetching and pulling, adding, removing and re-pointing a remote
 * (accepting only URL forms git resolves without a remote helper), reading
 * its URL, and setting a branch's upstream.
 */
export class GitRemotes {
  constructor(
    private readonly git: RemotesGitHost,
    private readonly tags: Pick<TagSync, 'remotesTakingTags'>,
  ) {}

  /**
   * Fetches a remote, or all of them, with every tag: git by itself leaves out
   * those on commits that no fetched branch has. `keptTags` are
   * the local tags that differ from the remote's and were left as they are;
   * git calls that a failure, though it fetched everything else.
   */
  async fetch(remote?: string, options?: { prune?: boolean }): Promise<{ keptTags: string[] }> {
    if (remote) this.git.assertSafeRef(remote, 'fetch');
    // `--tags`, but per remote: the option would override a remote's --no-tags.
    const tagged = await this.tags.remotesTakingTags(remote);
    const args = [...tagged.flatMap(name => ['-c', `remote.${name}.tagOpt=--tags`]), 'fetch'];
    if (remote) {
      args.push(remote);
    } else {
      args.push('--all');
    }
    if (options?.prune) {
      args.push('--prune');
    }
    args.push('--progress');
    try {
      await this.git.execWithAuthRetry(args, remote);
      return { keptTags: [] };
    } catch (err) {
      if (!(err instanceof GitError) || err.exitCode !== 1) throw err;
      const { tags, onlyClashes } = readTagClashes(err.stderr);
      if (!onlyClashes) throw err;
      return { keptTags: tags };
    }
  }

  /**
   * A fetch the user didn't ask for, of every remote or of the default one:
   * the current branch's, else the main one. It prunes, as the user's own
   * Fetch does, unless git's config says otherwise, and never asks for a login.
   */
  async fetchQuietly(from: 'default' | 'all'): Promise<void> {
    const remotes = await this.git.getRemoteNames();
    if (remotes.length === 0) return;
    const remote = from === 'all' ? '--all' : await this.defaultRemote(remotes);
    if (from !== 'all') this.git.assertSafeRef(remote, 'fetch');
    // In the config rather than `--prune`, which would override a remote's own setting.
    const prune = await readConfigValue(this.git, 'fetch.prune') === null ? ['-c', 'fetch.prune=true'] : [];
    await this.git.exec([...NEVER_ASK.args, ...prune, 'fetch', remote], { env: NEVER_ASK.env, timeout: this.git.longTimeoutMs() });
  }

  private async defaultRemote(remotes: string[]): Promise<string> {
    const tracked = trackedOnRemote((await this.git.branches()).find(b => b.current), remotes);
    if (tracked && remotes.includes(tracked.remote)) return tracked.remote;
    return mainRemote(remotes, await readConfigValue(this.git, 'checkout.defaultRemote'))!;
  }

  async pull(remote?: string, branch?: string, options?: { rebase?: boolean; autostash?: boolean }): Promise<string> {
    // git stashes the local changes and restores them once the pull is done,
    // after the user resolves any conflict it stops at.
    const args = ['pull', ...autostashArgs(options?.autostash)];
    // An explicit false means "merge": without --no-rebase, pull.rebase in the
    // user's config would still rebase. Undefined leaves it to that config.
    if (options?.rebase === true) {
      args.push('--rebase');
    } else if (options?.rebase === false) {
      args.push('--no-rebase');
    }
    if (remote) {
      this.git.assertSafeRef(remote, 'pull');
      args.push(remote);
      if (branch) {
        this.git.assertSafeRef(branch, 'pull');
        args.push(branch);
      }
    }
    return this.git.execWithAuthRetry(args, remote);
  }

  async addRemote(name: string, url: string): Promise<void> {
    this.git.assertSafeRef(name, 'remote add');
    this.assertSafeRemoteUrl(url);
    await this.git.exec(['remote', 'add', name, url]);
    this.git.invalidateRemoteNames();
  }

  /** Accept the URL forms git itself takes for a remote (git-clone(1) "GIT
   *  URLS"): a `scheme://` URL on a built-in transport, the scp-like
   *  `[user@]host:path` (including ~/.ssh/config aliases), and a local path.
   *  Refused: anything git could read as an option, control characters, the
   *  `<transport>::<address>` remote-helper syntax (`ext::` runs a command),
   *  and `scheme://` on a scheme git would hand to a `git-remote-<scheme>`
   *  helper. */
  private assertSafeRemoteUrl(url: string): void {
    if (typeof url !== 'string' || url.trim().length === 0 || url.startsWith('-') || hasControlChars(url)) {
      throw new RefusedError('remote-url-invalid');
    }
    const helper = url.match(/^([A-Za-z0-9][A-Za-z0-9+.-]*)::/);
    if (helper) throw new RefusedError('remote-url-unsupported', helper[0]);
    const m = url.match(/^([a-z][a-z0-9+.-]*):\/\//i);
    if (m) {
      const allowed = new Set(['http', 'https', 'git', 'ssh', 'git+ssh', 'ssh+git', 'ftp', 'ftps', 'file']);
      if (!allowed.has(m[1].toLowerCase())) throw new RefusedError('remote-url-unsupported', m[0]);
    }
    // Otherwise it is scp-like (a ':' before any '/') or a local path, both
    // of which git resolves without a remote helper.
  }

  async getRemoteUrl(remote: string): Promise<string> {
    this.git.assertSafeRef(remote, 'remote get-url');
    const raw = await this.git.exec(['remote', 'get-url', remote]);
    return raw.trim();
  }

  /** The login git's credential helper keeps for a web address, or null. Never asks for one. */
  async savedLogin(url: string): Promise<{ username: string; password: string } | null> {
    if (hasControlChars(url)) throw new Error('Not a web address');
    let answer: string;
    try {
      answer = await this.git.exec([...NEVER_ASK.args, 'credential', 'fill'], { stdin: `url=${url}\n\n`, env: NEVER_ASK.env });
    } catch {
      // How git says that it has none.
      return null;
    }
    const value = (key: string) => answer.split(/\r?\n/).find(line => line.startsWith(`${key}=`))?.slice(key.length + 1);
    const password = value('password');
    return password ? { username: value('username') ?? '', password } : null;
  }

  /**
   * The remote URL to derive a web page from (commit auto-links, "open
   * remote in browser"). `git remote get-url` applies `url.<base>.insteadOf`,
   * which often swaps in an SSH-only host (#127), so prefer the URL as
   * written in the config. Fall back to the rewritten one when the configured
   * value is a shorthand that only makes sense after rewriting (`gh:owner/repo`).
   */
  async getRemoteWebSourceUrl(remote: string): Promise<string> {
    this.git.assertSafeRef(remote, 'remote get-url');
    // The configured URL usually settles it, so git's rewrite is read only when needed.
    try {
      const raw = await this.git.exec(['config', '--get-all', `remote.${remote}.url`]);
      const configured = raw.split('\n')[0]?.trim() ?? '';
      if (configured && parseRemoteHost(configured)) return configured;
    } catch {
      // No url key of its own: use what git resolved.
    }
    return this.getRemoteUrl(remote);
  }

  async removeRemote(name: string): Promise<void> {
    this.git.assertSafeRef(name, 'remote remove');
    await this.git.exec(['remote', 'remove', name]);
    this.git.invalidateRemoteNames();
  }

  /** Point an existing remote at a new URL (fetch and push both follow it,
   *  unless a separate pushurl is configured). */
  async setRemoteUrl(name: string, url: string): Promise<void> {
    this.git.assertSafeRef(name, 'remote set-url');
    this.assertSafeRemoteUrl(url);
    await this.git.exec(['remote', 'set-url', name, url]);
  }

  async setUpstream(localBranch: string, remote: string, remoteBranch: string, options?: { createRemote?: boolean }): Promise<void> {
    this.git.assertSafeRef(localBranch, 'setUpstream');
    this.git.assertSafeRef(remote, 'setUpstream');
    this.git.assertSafeRef(remoteBranch, 'setUpstream');
    if (options?.createRemote) {
      // Full refs on both sides: a tag sharing the branch's name makes the
      // short refspec ambiguous ("src refspec matches more than one").
      await this.git.execWithAuthRetry(['push', '-u', remote, `${headRef(localBranch)}:${headRef(remoteBranch)}`], remote);
    } else {
      // The full ref: a local branch named `<remote>/<branch>` would make the
      // short name ambiguous, and git refuses it.
      await this.git.exec(['branch', '--set-upstream-to', remoteBranchRef(remote, remoteBranch), localBranch]);
    }
  }
}
