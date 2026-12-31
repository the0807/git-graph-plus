import { createHash } from 'crypto';
import type * as vscode from 'vscode';
import { currentRepoHost } from '../git/current-host';
import { BISECT_MARKER } from '../git/git-bisect';
import { OPERATION_MARKERS } from '../git/git-operation';
import type { RepoHost } from '../git/repo-host';
import type { RepoChange } from '../git/types';
import { runInBackground } from '../utils/background';
import { logWarning } from '../utils/log';
import type { RepoWatcher, RepoWatcherOptions } from './repo-watcher';

/** The pause between two looks at a repository on a server. */
export const POLL_MS = 5_000;
const LONGEST_POLL_MS = 60_000;
/** A large or far repository is left alone for this many times as long as
 *  the look at it took. */
const REST = 10;
const TIMEOUT_MS = 60_000;

/** Digests of what a repository looks like; equal while nothing changed. */
export interface RepoState { refs: string; operation: string; status: string }

const digest = (...parts: string[]) => createHash('sha1').update(parts.join('\0')).digest('base64');

/** What is known of a repository that something else looked at meanwhile. */
const UNKNOWN: RepoState = { refs: '', operation: '', status: '' };

/** An edit to a file that is modified already doesn't show: the graph has
 *  one row for all uncommitted changes, which stays the same. */
export async function readRepoState(host: RepoHost, repoPath: string, refsOnly: boolean): Promise<RepoState> {
  const { gitDir, commonDir } = await host.gitDirs(repoPath);
  const git = (...args: string[]) => host.runGit(args, { cwd: repoPath, timeoutMs: TIMEOUT_MS, fallbackEncoding: null });
  const fileState = async (...path: string[]) => {
    const info = await host.stat(host.path.join(...path));
    return info ? `${info.mtimeMs}:${info.size}` : '';
  };
  const [refs, worktrees, stashes, config, bisect, status, ...operation] = await Promise.all([
    git('for-each-ref', '--format=%(objectname) %(refname) %(symref)'),
    // Tells where HEAD is, too.
    git('worktree', 'list', '--porcelain'),
    // The ref is only the newest one.
    fileState(commonDir, 'logs', 'refs', 'stash'),
    fileState(commonDir, 'config'),
    // Starting one alone moves no ref.
    refsOnly ? '' : fileState(gitDir, BISECT_MARKER),
    // As the graph reads it.
    refsOnly ? '' : git('status', '--porcelain', '-z', '-uall'),
    ...(refsOnly ? [] : [...OPERATION_MARKERS, 'REBASE_HEAD'].map(marker => fileState(gitDir, marker))),
  ]);
  return { refs: digest(refs, worktrees, stashes, config, bisect), operation: digest(...operation), status: digest(status) };
}

/** Finds out about changes on a machine whose files can't be watched, by
 *  looking every few seconds while the repository is in view. */
export class RepoPoller implements RepoWatcher {
  private readonly host = currentRepoHost();
  private readonly visibilityChange: vscode.Disposable;
  private seen: RepoState | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private checking = false;
  /** Asked for while a check was running. */
  private again = false;
  /** The refs found next are the panel's own doing. */
  private absorbing = false;
  private failures = 0;
  private isEnabled = true;
  private disposed = false;

  constructor(
    private readonly repoPath: string,
    private readonly onChange: (what: RepoChange) => void,
    private readonly options: RepoWatcherOptions,
  ) {
    this.visibilityChange = options.visibility.onChange(() => this.checkIn(0));
    this.checkIn(0);
  }

  get enabled(): boolean { return this.isEnabled; }

  set enabled(enabled: boolean) {
    if (enabled === this.isEnabled) return;
    this.isEnabled = enabled;
    this.checkIn(0);
  }

  suppress(): void {
    if (!this.isEnabled) return;
    this.absorbing = true;
    this.checkIn(0);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.visibilityChange.dispose();
  }

  private checkIn(ms: number): void {
    clearTimeout(this.timer);
    // After the panel's own operation it looks out of view too: later, others'
    // changes would be taken for the panel's.
    if (this.disposed || !this.isEnabled || !(this.options.visibility.visible || this.absorbing)) return;
    if (this.checking) this.again = true;
    else this.timer = setTimeout(() => runInBackground(this.check(), 'looking for changes'), ms);
  }

  private async check(): Promise<void> {
    this.checking = true;
    this.again = false;
    const absorb = this.absorbing;
    this.absorbing = false;
    if (this.options.covered?.()) {
      // The first look after it tells what it missed.
      this.seen ??= UNKNOWN;
      this.checking = false;
      this.checkIn(POLL_MS);
      return;
    }
    const started = Date.now();
    let wait: number;
    try {
      const state = await readRepoState(this.host, this.repoPath, this.options.refsOnly ?? false);
      this.failures = 0;
      wait = Math.max(POLL_MS, REST * (Date.now() - started));
      // An operation that ended meanwhile may be in this state or not yet.
      this.report(state, absorb || this.absorbing);
    } catch (err) {
      if (this.failures++ === 0) logWarning('looking for changes failed', err);
      wait = POLL_MS * 2 ** this.failures;
      // Out of view it isn't tried again: one refresh too many is better than
      // a change not shown.
      this.absorbing ||= absorb && this.options.visibility.visible;
    } finally {
      this.checking = false;
    }
    this.checkIn(this.again ? 0 : Math.min(wait, LONGEST_POLL_MS));
  }

  private report(state: RepoState, absorbRefs: boolean): void {
    const { seen } = this;
    this.seen = state;
    if (!seen || this.disposed || !this.isEnabled) return;
    if (state.refs !== seen.refs && !absorbRefs) this.onChange('refs');
    else if (state.operation !== seen.operation) this.onChange('operation');
    else if (state.status !== seen.status) this.onChange('status');
  }
}
