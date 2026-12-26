import { RefusedError } from './git-error';
import type { GitHost } from './git-host';
import { headRef, HEADS_PREFIX } from './ref-names';
import type { BisectState, HeadInfo, OperationState, UndoableAction, UndoPlan } from './types';

/** The git access GitUndo needs, provided by GitService. */
export type UndoGitHost = Pick<GitHost, 'exec'>;

/** How far back to look past the entries a stash leaves. */
const ENTRIES = 20;

interface Entry { hash: string; message: string }

/** What HEAD's reflog message says was done. git writes the command as it was
 *  typed ("pull -q origin main: Fast-forward"), and a rebase, also one that a
 *  pull ran, names its step in parentheses. */
export function undoableAction(message: string): UndoableAction | null {
  const step = /^(?:rebase|pull)\b.* \(([\w ]+)\): /.exec(message)?.[1];
  if (step) return step === 'finish' ? 'rebase' : null;
  if (message.startsWith('commit: ')) return 'commit';
  if (message.startsWith('commit (amend): ')) return 'amend';
  if (/^(?:commit \(merge\)|merge\b.*): /.test(message)) return 'merge';
  if (/^(?:commit \(cherry-pick\)|cherry-pick): /.test(message)) return 'cherry-pick';
  if (message.startsWith('revert: ')) return 'revert';
  if (/^pull\b.*: /.test(message)) return 'pull';
  if (message.startsWith('reset: ')) return 'reset';
  if (message.startsWith('checkout: moving from ')) return 'checkout';
  return null;
}

/**
 * Undoes the last thing that moved HEAD, as its reflog tells: a commit, an
 * amend, a merge, a rebase, a reset, a checkout. Uncommitted changes are never
 * thrown away. Undoing is an entry of its own, so undoing again redoes it.
 */
export class GitUndo {
  constructor(
    private readonly git: UndoGitHost,
    private readonly repo: {
      head(): Promise<HeadInfo>;
      operation(): Promise<OperationState>;
      bisect(): Promise<BisectState | null>;
    },
  ) {}

  /** What undoing would do now. */
  async plan(): Promise<UndoPlan> {
    const [operation, bisect, head] = await Promise.all([this.repo.operation(), this.repo.bisect(), this.repo.head()]);
    if (operation.type || bisect) return { kind: 'none', reason: 'busy' };
    if (!head.hash) return { kind: 'none', reason: 'empty' };
    const entries = await this.entries('HEAD');
    // A stash resets to HEAD, which moves nothing.
    const at = entries.findIndex((e, i) => !(e.message.startsWith('reset: ') && e.hash === entries[i + 1]?.hash));
    const last = entries[at];
    if (!last) return { kind: 'none', reason: 'empty' };
    const { message } = last;
    const none: UndoPlan = { kind: 'none', reason: 'unsupported', message };
    const action = undoableAction(message);
    // Something moved the branch without HEAD's reflog telling.
    if (!action || last.hash !== head.hash) return none;
    const before = entries[at + 1]?.hash;
    if (!before) return none;
    if (action === 'checkout') return await this.checkoutPlan(message, head.hash, before) ?? none;

    const branch = head.detached ? null : await this.currentBranch();
    const to = action === 'rebase' ? await this.beforeRebase(message, branch, head.hash) : before;
    if (!to || to === head.hash) return none;
    const [mode, pushedTo] = await Promise.all([
      this.resetMode(action, to),
      // What a pull brought in is on the upstream of course.
      branch && action !== 'pull' ? this.upstreamLosing(branch, head.hash, to) : null,
    ]);
    return { kind: 'reset', action, message, mode, branch, from: head.hash, to, pushedTo };
  }

  /** Undo as `planned`, unless something has changed since it was shown. */
  async run(planned: UndoPlan): Promise<void> {
    const plan = await this.plan();
    if (plan.kind === 'none' || JSON.stringify(plan) !== JSON.stringify(planned)) throw new RefusedError('undo-changed');
    if (plan.kind === 'checkout') {
      await this.git.exec(['checkout', ...(plan.detached ? ['--detach'] : []), plan.to, '--']);
    } else {
      await this.git.exec(['reset', `--${plan.mode}`, plan.to, '--']);
    }
  }

  private async entries(ref: string): Promise<Entry[]> {
    const out = await this.git.exec(['reflog', 'show', '--format=%H%x00%gs', '-n', String(ENTRIES), ref, '--']);
    return out.split('\n').filter(Boolean).map(line => {
      const [hash, message = ''] = line.split('\0');
      return { hash, message };
    });
  }

  private async currentBranch(): Promise<string | null> {
    const ref = (await this.git.exec(['symbolic-ref', '-q', 'HEAD'])).trim();
    return ref.startsWith(HEADS_PREFIX) ? ref.slice(HEADS_PREFIX.length) : null;
  }

  /** `checkout: moving from <branch or hash> to <what>`. */
  private async checkoutPlan(message: string, from: string, before: string): Promise<UndoPlan | null> {
    // A branch's name has no spaces.
    const left = /^checkout: moving from (\S+) to /.exec(message)?.[1];
    if (!left) return null;
    const isBranch = await this.git.exec(['show-ref', '--verify', '--quiet', headRef(left)]).then(() => true, () => false);
    if (isBranch) return { kind: 'checkout', message, from, to: left, detached: false };
    // HEAD was detached: git names the commit then. Anything else is a branch deleted since.
    return left === before ? { kind: 'checkout', message, from, to: before, detached: true } : null;
  }

  /** Where the branch was before a rebase. HEAD's reflog lists each commit it
   *  picked, the branch's own has the rebase as one entry. */
  private async beforeRebase(message: string, branch: string | null, head: string): Promise<string | null> {
    if (!branch || !message.endsWith(`returning to ${headRef(branch)}`)) return null;
    const [last, before] = await this.entries(headRef(branch));
    return last?.hash === head && undoableAction(last.message) === 'rebase' && before ? before.hash : null;
  }

  /**
   * - `soft` for a commit: its changes stay staged.
   * - `keep` where files have to change with the branch: git refuses when one
   *   of them has uncommitted changes.
   * - `mixed` for a soft or mixed reset, which left the changes in the files:
   *   only the branch moves.
   */
  private async resetMode(action: UndoableAction, to: string): Promise<'soft' | 'mixed' | 'keep'> {
    if (action === 'commit' || action === 'amend') return 'soft';
    if (action !== 'reset') return 'keep';
    const [differ, status] = await Promise.all([
      this.git.exec(['diff', '--name-only', '--no-renames', '-z', 'HEAD', to, '--']),
      this.git.exec(['status', '--porcelain', '--no-renames', '--untracked-files=all', '-z']),
    ]);
    const files = differ.split('\0').filter(Boolean);
    const changed = new Set(status.split('\0').filter(Boolean).map(line => line.slice(3)));
    return files.length > 0 && files.every(file => changed.has(file)) ? 'mixed' : 'keep';
  }

  /** The branch's upstream when it has `from` and going to `to` takes commits
   *  off the branch, else null: bringing some back leaves nothing out. */
  private async upstreamLosing(branch: string, from: string, to: string): Promise<string | null> {
    const upstream = (await this.git.exec(['for-each-ref', '--format=%(upstream)', headRef(branch)])).trim();
    if (!upstream || await this.isAncestor(from, to)) return null;
    return await this.isAncestor(from, upstream) ? upstream : null;
  }

  private isAncestor(hash: string, of: string): Promise<boolean> {
    // Exits 1 when it isn't, and 128 when `of` is an upstream that is gone.
    return this.git.exec(['merge-base', '--is-ancestor', hash, of]).then(() => true, () => false);
  }
}
