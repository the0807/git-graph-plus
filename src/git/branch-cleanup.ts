import { mapLimit } from '../utils/map-limit';
import { pathBatches } from '../utils/path-batches';
import { logWarning } from '../utils/log';
import type { GitHost } from './git-host';
import { headRef, HEADS_PREFIX } from './ref-names';
import type { BranchCleanup, CleanupBranch, CleanupCandidate, FlowConfig } from './types';

/** The git access BranchCleaner needs, provided by GitService. */
export type CleanupGitHost = Pick<GitHost, 'exec' | 'assertSafeRef' | 'worktreeList'>;

/** Branches a repository keeps, whether or not they are merged. */
const LONG_LIVED: readonly string[] = ['main', 'master', 'develop'];

/** The branches of a repository that go on after a merge. */
function longLivedBranches(base: string | null, flow: FlowConfig | null): Set<string> {
  return new Set([...LONG_LIVED, ...(flow?.bases ?? []).map(b => b.name), ...(base ? [base] : [])]);
}

/** How many `rev-list --count` run at once. */
const COUNTS_AT_ONCE = 6;

interface ListedBranch extends CleanupCandidate { upstream: string; gone: boolean; current: boolean }

/**
 * Finds the local branches that are no longer needed (merged into the default
 * branch, or whose upstream is gone) and deletes the ones picked.
 */
export class BranchCleaner {
  constructor(
    private readonly git: CleanupGitHost,
    private readonly repo: { defaultBranch(): Promise<string | null>; flowConfig(): Promise<FlowConfig | null> },
  ) {}

  private async localBranches(): Promise<ListedBranch[]> {
    const out = await this.git.exec([
      'for-each-ref', '--format=%(refname)%00%(objectname)%00%(upstream)%00%(upstream:track,nobracket)%00%(HEAD)%00%(authorname)%00%(authoremail:trim)%00%(authordate:iso-strict)%00%(committerdate:iso-strict)%00%(contents:subject)', 'refs/heads',
    ]);
    return out.split('\n').filter(Boolean).map(line => {
      const [ref, hash, upstream, track, head, author, authorEmail, authorDate, committerDate, subject] = line.split('\0');
      return { name: ref.slice(HEADS_PREFIX.length), hash, upstream, gone: track === 'gone', current: head === '*', subject, author, authorEmail, authorDate, committerDate };
    });
  }

  async longLived(): Promise<Set<string>> {
    return longLivedBranches(...await Promise.all([this.repo.defaultBranch(), this.repo.flowConfig()]));
  }

  async list(): Promise<BranchCleanup> {
    const [branches, base, flow, worktrees] = await Promise.all([
      this.localBranches(), this.repo.defaultBranch(), this.repo.flowConfig(), this.git.worktreeList(),
    ]);
    const kept = new Set([...longLivedBranches(base, flow), ...worktrees.map(w => w.branch)]);
    const candidates = branches.filter(b => !b.current && !kept.has(b.name));
    const { merged, tips } = await this.mergedInto(branches.find(b => b.name === base));
    const gone = candidates.filter(b => b.gone && !merged.has(b.name));
    // A squash-merged branch is among these: git can't tell that it was merged.
    const unmerged = await mapLimit(gone, COUNTS_AT_ONCE, b => this.unmergedCount(b.hash, base));
    const pick = ({ name, hash, subject, author, authorEmail, authorDate, committerDate }: ListedBranch): CleanupCandidate => ({ name, hash, subject, author, authorEmail, authorDate, committerDate });
    return {
      base,
      merged: candidates.filter(b => merged.has(b.name)).map(b => ({ ...pick(b), atBase: tips.has(b.hash) })),
      gone: gone.map((b, i) => ({ ...pick(b), unmerged: unmerged[i] })),
    };
  }

  /** The branches merged into `base`, or into its upstream, which has the
   *  merged pull requests that `base` hasn't pulled yet. `tips`: the commits
   *  those two are on. */
  private async mergedInto(base: ListedBranch | undefined): Promise<{ merged: Set<string>; tips: Set<string> }> {
    if (!base) return { merged: new Set(), tips: new Set() };
    const targets = [headRef(base.name), ...(base.upstream && !base.gone ? [base.upstream] : [])];
    const [tips, ...lists] = await Promise.all([
      this.git.exec(['for-each-ref', '--format=%(objectname)', ...targets]),
      ...targets.map(target => this.git.exec(['for-each-ref', `--merged=${target}`, '--format=%(refname)', 'refs/heads'])),
    ]);
    return {
      merged: new Set(lists.flatMap(out => out.split('\n').filter(Boolean).map(ref => ref.slice(HEADS_PREFIX.length)))),
      tips: new Set(tips.split('\n').filter(Boolean)),
    };
  }

  /** How many commits only this branch has: neither `base` nor a remote does. */
  private async unmergedCount(hash: string, base: string | null): Promise<number> {
    const out = await this.git.exec(['rev-list', '--count', hash, '--not', ...(base ? [headRef(base)] : []), '--remotes', '--']);
    return parseInt(out.trim(), 10) || 0;
  }

  /**
   * Delete `picked`, leaving out a branch that has moved since it was listed:
   * it can have commits the user hasn't seen. Returns which are gone and which
   * are still there.
   */
  async delete(picked: readonly CleanupBranch[]): Promise<{ deleted: string[]; kept: string[] }> {
    for (const { name } of picked) this.git.assertSafeRef(name, 'branch -D');
    const before = new Map((await this.localBranches()).map(b => [b.name, b.hash]));
    const names = picked.filter(b => before.get(b.name) === b.hash).map(b => b.name);
    // In batches: hundreds of names overflow Windows' command line.
    for (const batch of pathBatches(names)) {
      try {
        // -D: merged is judged against the default branch, `-d` asks HEAD.
        await this.git.exec(['branch', '-D', ...batch]);
      } catch (err) {
        // git deletes the others all the same; what is left is told below.
        logWarning('deleting some branches failed', err);
      }
    }
    const after = new Set((await this.localBranches()).map(b => b.name));
    return {
      deleted: names.filter(name => !after.has(name)),
      kept: picked.map(b => b.name).filter(name => after.has(name)),
    };
  }
}
