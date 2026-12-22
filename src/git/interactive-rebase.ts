import { autostashArgs } from './autostash';
import { randomUUID } from 'crypto';
import { GitError, RefusedError } from './git-error';
import { buildRebaseTodo, type RebaseTodoInput } from './rebase-todo';
import type { RepoHost } from './repo-host';
import type { WorktreeInfo } from './types';
import { headRef } from './ref-names';

/** The git access GitInteractiveRebase needs, provided by GitService. */
export interface InteractiveRebaseGitHost {
  readonly repoHost: RepoHost;
  exec(args: string[], options?: { timeout?: number; env?: Record<string, string> }): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  gitDir(): Promise<string>;
  warn(what: string, err?: unknown): void;
  worktreeList(): Promise<WorktreeInfo[]>;
  /** The timeout for a command that may legitimately run long (network budget). */
  longTimeoutMs(): number;
}

/**
 * `git rebase -i` driven from a todo list the user arranged in the panel:
 * the list is written to a file that GIT_SEQUENCE_EDITOR copies over git's
 * own todo, honoring `rebase.updateRefs`.
 */
export class GitInteractiveRebase {
  constructor(private readonly git: InteractiveRebaseGitHost) {}

  /**
   * Interactive rebase: takes a list of todo entries and applies them.
   * Each entry: { action: 'pick'|'squash'|'fixup'|'edit'|'reword'|'drop', hash: string }
   * A null `base` rebases from the root commit (`git rebase -i --root`), so the
   * root itself is in the todo list (#129). `autostash` stashes tracked local
   * changes before the rebase and reapplies them after it (#131).
   */
  async run(
    base: string | null,
    todos: RebaseTodoInput[],
    options?: { autostash?: boolean }
  ): Promise<void> {
    if (base !== null) this.git.assertSafeRef(base, 'rebase -i');
    const rebaseArgs = ['rebase', '-i', ...autostashArgs(options?.autostash), base ?? '--root'];
    const todoContent = buildRebaseTodo(todos, await this.updateRefs());
    await this.assertListIsCurrent(base, todos);
    const { repoHost } = this.git;
    const gitDir = await this.git.gitDir();
    const todoFile = repoHost.path.join(gitDir, `ghg-rebase-todo-${randomUUID()}`);

    try {
      await repoHost.writeFile(todoFile, todoContent);

      // Overlay the rebase-todo with our prebuilt one. git runs the sequence
      // editor through sh on every platform (Git for Windows ships its own),
      // so `cp` works everywhere; the path goes in an env var rather than the
      // command string, so a repo path with &, |, (, ), spaces or quotes needs
      // no escaping.
      try {
        await this.git.exec(rebaseArgs, {
          env: { GHG_TODO_FILE: todoFile, GIT_SEQUENCE_EDITOR: `cp -- "$GHG_TODO_FILE"` },
          // A hook or `exec` line that waits for input would otherwise keep the
          // UI busy forever. Long rebases are legitimate, so allow at least the
          // network-operation budget.
          timeout: this.git.longTimeoutMs(),
        });
      } catch (err) {
        // git rebase -i exits non-zero when it intentionally pauses for an `edit`
        // step or a conflict. In both cases `.git/rebase-merge` (or rebase-apply)
        // remains on disk and the UI banner will guide the user to continue / abort.
        // Treat that as a successful "paused" outcome instead of throwing, which
        // would surface a redundant error dialog on top of the banner. A timeout
        // or spawn failure (no exit code) is still an error.
        if (!(err instanceof GitError) || err.exitCode === null) throw err;
        if (!(await this.stoppedMidway(gitDir))) {
          // git refused the todo before applying anything (e.g. an invalid
          // line) yet left the rebase open with HEAD on the base: undo that
          // so the branch and working tree are back as they were.
          if (await repoHost.exists(repoHost.path.join(gitDir, 'rebase-merge'))) {
            await this.git.exec(['rebase', '--abort']).catch((abortErr: unknown) => this.git.warn('rebase --abort failed', abortErr));
          }
          throw err;
        }
      }
    } finally {
      // Best effort: a leftover temp file is harmless and may already be gone.
      await repoHost.removeFile(todoFile).catch(() => {});
    }
  }

  /**
   * Refuses a list that no longer names the commits git would rebase (one was
   * made, amended or reset while the editor was open): git drops a commit its
   * todo leaves out. The same commits as {@link GitLog.getRebaseCommits}.
   */
  private async assertListIsCurrent(base: string | null, todos: readonly RebaseTodoInput[]): Promise<void> {
    const raw = await this.git.exec(['rev-list', '--no-merges', base === null ? 'HEAD' : `${base}..HEAD`, '--']);
    const current = new Set(raw.split('\n').filter(Boolean));
    const listed = new Set(todos.map(todo => todo.hash));
    if (current.size !== listed.size || [...listed].some(hash => !current.has(hash))) throw new RefusedError('rebase-list-changed');
  }

  /** Whether an interactive rebase stopped after running at least one todo
   *  line (an `edit`, a conflict, a failing `exec`): git records each line it
   *  ran in rebase-merge/done, which stays empty when the todo was refused. */
  private async stoppedMidway(gitDir: string): Promise<boolean> {
    const { repoHost } = this.git;
    const done = await repoHost.readFile(repoHost.path.join(gitDir, 'rebase-merge', 'done')).catch(() => '');
    return done.toString().trim().length > 0;
  }

  /**
   * The `update-ref` targets git would add to the todo under
   * `rebase.updateRefs`: local branches by the commit they point at, minus
   * any checked out in a worktree (the current branch included), which git
   * leaves alone too. Undefined when the setting is off.
   */
  private async updateRefs(): Promise<Map<string, string[]> | undefined> {
    const enabled = (await this.git.exec(['config', '--type=bool', '--get', 'rebase.updateRefs'])
      .catch(() => '')).trim() === 'true';
    if (!enabled) return undefined;
    const [raw, worktrees] = await Promise.all([
      this.git.exec(['for-each-ref', '--format=%(objectname)%00%(refname)', 'refs/heads']),
      this.git.worktreeList(),
    ]);
    const checkedOut = new Set(worktrees.map(w => headRef(w.branch)));
    const byCommit = new Map<string, string[]>();
    for (const line of raw.split('\n')) {
      const [hash, ref] = line.split('\0');
      if (!hash || !ref || checkedOut.has(ref)) continue;
      const list = byCommit.get(hash);
      if (list) list.push(ref); else byCommit.set(hash, [ref]);
    }
    return byCommit;
  }
}
