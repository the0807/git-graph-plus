import { literalPaths } from './pathspec';
import { pathBatches } from '../utils/path-batches';
import { logWarning } from '../utils/log';
import type { RepoHost } from './repo-host';
import type { OperationState, RebaseInProgress } from './types';
import { parseBatchCheck } from './cat-file';
import { HEADS_PREFIX } from './ref-names';

/** Refs git keeps while a merge, cherry-pick or revert waits to be finished. */
const OPERATION_HEADS = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'] as const;

/**
 * What git leaves in the gitdir while an operation is in progress: the heads
 * above (files, outside the reftable backend), a squash merge's message, the
 * rebase/am state directories and the one of a cherry-pick or revert of
 * several commits. REBASE_HEAD is no marker: git leaves it
 * behind after a rebase finishes.
 */
export const OPERATION_MARKERS: readonly string[] = [...OPERATION_HEADS, 'SQUASH_MSG', 'rebase-merge', 'rebase-apply', 'sequencer'];

/** The line below which git ignores the rest of a commit message that is
 *  cleaned up with `scissors`, after its comment character. */
const SCISSORS = '------------------------ >8 ------------------------';

/** The git access GitOperation needs, provided by GitService. */
export interface OperationGitHost {
  readonly repoHost: RepoHost;
  exec(args: string[], options?: { stdin?: string }): Promise<string>;
  gitDir(): Promise<string>;
}

/**
 * The operation in progress (merge, rebase, am, cherry-pick, revert or a
 * squash merge): which one it is, its conflicted files, and continuing or
 * aborting it with the command that operation takes.
 */
export class GitOperation {
  constructor(private readonly git: OperationGitHost) {}

  async conflictFiles(): Promise<string[]> {
    try {
      // -z: without it git C-quotes non-ASCII names (core.quotePath), e.g.
      // "\355\225\234.txt", which no longer names the file.
      const raw = await this.git.exec(['diff', '--name-only', '-z', '--diff-filter=U']);
      return [...new Set(raw.split('\0').filter(Boolean))];
    } catch (err) {
      logWarning('failed to get conflict files', err);
      return [];
    }
  }

  async state(): Promise<OperationState> {
    const gitDir = await this.git.gitDir();
    const { repoHost } = this.git;
    const has = (...names: string[]) => repoHost.exists(repoHost.path.join(gitDir, ...names));
    const [out, applying, rebaseMerge, rebaseApply, sequence, squash] = await Promise.all([
      // One process answers all three: `cat-file --batch-check` prints `<name> missing`
      // for each that doesn't exist. Reading refs through git (not as files) also
      // finds them where the reftable backend stores them.
      this.git.exec(['cat-file', '--batch-check'], { stdin: OPERATION_HEADS.join('\n') + '\n' }).catch(() => ''),
      has('rebase-apply', 'applying'),
      has('rebase-merge'),
      has('rebase-apply'),
      this.sequenceCommand(gitDir),
      has('SQUASH_MSG'),
    ]);
    const [merge, cherryPick, revert] = parseBatchCheck(out, OPERATION_HEADS.length).map(found => found !== null);
    // Don't rely on REBASE_HEAD: git leaves it behind after `rebase --continue`
    // succeeds, which would falsely report a rebase as still in progress. The
    // canonical marker is the rebase state directory. Checked before
    // MERGE_HEAD: a `rebase -r` stopped at a conflicting merge has both, and
    // only `rebase --continue`/`--abort` finish it.
    // `git am` keeps its state in rebase-apply too, marked by an `applying`
    // file; continuing or aborting it with `rebase` would fail.
    if (applying) return { type: 'am' };
    if (rebaseMerge || rebaseApply) return { type: 'rebase' };
    if (merge) return { type: 'merge' };
    if (cherryPick) return { type: 'cherry-pick' };
    if (revert) return { type: 'revert' };
    // Committing the commit it stopped at outside `--continue` removes the
    // head, but not the list of the commits still to apply.
    if (sequence) return { type: sequence, betweenCommits: true };
    if (squash) return { type: 'squash' };
    return { type: null };
  }

  /** The rebase in progress. HEAD is detached until it ends, so that git lists
   *  its worktree without a branch. */
  async rebase(): Promise<RebaseInProgress | null> {
    const { repoHost } = this.git;
    const gitDir = await this.git.gitDir();
    for (const dir of ['rebase-merge', 'rebase-apply']) {
      let name: string;
      try {
        name = (await repoHost.readFile(repoHost.path.join(gitDir, dir, 'head-name'))).toString('utf8').trim();
      } catch {
        continue; // none in progress, or `git am`, which has no such file
      }
      // `detached HEAD` for one that started without a branch.
      return { branch: name.startsWith(HEADS_PREFIX) ? name.slice(HEADS_PREFIX.length) : null };
    }
    return null;
  }

  /** Which command's remaining commits `.git/sequencer/todo` lists, read from
   *  its first instruction (`pick <hash> ...` or `revert <hash> ...`). */
  private async sequenceCommand(gitDir: string): Promise<'cherry-pick' | 'revert' | null> {
    const { repoHost } = this.git;
    let todo: string;
    try {
      todo = (await repoHost.readFile(repoHost.path.join(gitDir, 'sequencer', 'todo'))).toString('utf8');
    } catch {
      return null; // no sequence in progress
    }
    const command = /^(pick|p|revert)\s/m.exec(todo)?.[1];
    if (!command) return null;
    return command === 'revert' ? 'revert' : 'cherry-pick';
  }

  async continue(): Promise<void> {
    // Mark the conflicted (unmerged) files as resolved before continuing, and
    // only those: `add -A` would also sweep unrelated edits and untracked
    // files into the merge/rebase/cherry-pick commit. -A within the pathspec
    // records a "deleted by us/them" resolution where the file is gone.
    const conflicted = await this.conflictFiles();
    // In batches: hundreds of conflicted paths overflow Windows' command line.
    for (const batch of pathBatches(literalPaths(conflicted))) {
      await this.git.exec(['add', '-A', '--', ...batch]);
    }
    const state = await this.state();
    switch (state.type) {
      // `merge --continue` takes no --cleanup and would drop the user's own
      // `#` lines; it is this commit otherwise.
      case 'merge': await this.git.exec(await this.hasScissors() ? ['commit', '--cleanup=scissors'] : ['merge', '--continue']); break;
      // Not --no-edit: that skips the comment cleanup, and git's `# Conflicts:`
      // list would stay in the message. The editor is a no-op (gitEnv).
      case 'squash': await this.git.exec(['commit', ...(await this.hasScissors() ? ['--cleanup=scissors'] : [])]); break;
      case 'rebase': await this.git.exec(['rebase', '--continue']); break;
      case 'am': await this.git.exec(['am', '--continue']); break;
      case 'cherry-pick': await this.continueSequence('cherry-pick', 'CHERRY_PICK_HEAD'); break;
      case 'revert': await this.continueSequence('revert', 'REVERT_HEAD'); break;
    }
  }

  /** Whether the message of the merge or squash in progress marks where git's comments
   *  start, as one the user wrote does (GitBranches.merge). A squash
   *  has git's comments there too, after its SQUASH_MSG. */
  private async hasScissors(): Promise<boolean> {
    const { repoHost } = this.git;
    try {
      const message = await repoHost.readFile(repoHost.path.join(await this.git.gitDir(), 'MERGE_MSG'));
      return message.toString('utf8').includes(SCISSORS);
    } catch {
      return false; // no message left: git decides what to do
    }
  }

  /**
   * Continue a cherry-pick or revert. `--continue` refuses a commit with
   * nothing left to commit (resolved to what HEAD already has, or applied
   * before) and asks for `--skip`, so skip those, as `rebase --continue` does
   * by itself.
   */
  private async continueSequence(command: 'cherry-pick' | 'revert', head: string): Promise<void> {
    let skipped: string | null = null;
    for (;;) {
      const empty = await this.emptyStop(head);
      try {
        await this.git.exec([command, empty ? '--skip' : '--continue']);
        return;
      } catch (err) {
        // It can stop again at a later commit that is empty too. The same one
        // twice means skipping failed.
        const next = await this.emptyStop(head);
        if (!next || next === empty || next === skipped) throw err;
        skipped = empty;
      }
    }
  }

  /** The commit a cherry-pick or revert stopped at when it has nothing to
   *  commit: no conflict left and nothing staged. Null otherwise. */
  private async emptyStop(head: string): Promise<string | null> {
    const stopped = (await this.git.exec(['rev-parse', '--verify', '--quiet', head]).catch(() => '')).trim();
    if (!stopped) return null;
    const staged = await this.git.exec(['diff', '--cached', '--name-only', '-z']);
    return staged === '' ? stopped : null;
  }

  async abort(): Promise<void> {
    const state = await this.state();
    switch (state.type) {
      case 'merge': await this.git.exec(['merge', '--abort']); break;
      // git has no `merge --squash --abort`. `reset --merge` drops what the
      // squash staged and its SQUASH_MSG, like `merge --abort` does, while
      // keeping unrelated local edits that `reset --hard` would destroy.
      case 'squash': await this.git.exec(['reset', '--merge', 'HEAD', '--']); break;
      case 'rebase': await this.git.exec(['rebase', '--abort']); break;
      case 'am': await this.git.exec(['am', '--abort']); break;
      case 'cherry-pick': await this.git.exec(['cherry-pick', '--abort']); break;
      case 'revert': await this.git.exec(['revert', '--abort']); break;
    }
  }
}
