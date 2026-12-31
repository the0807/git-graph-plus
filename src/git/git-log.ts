import { changeCounts } from './change-counts';
import { LOCAL_SOURCE } from './source-filter';
import { GitError } from './git-error';
import { parseLog, uncommittedFiles } from './git-parser';
import { readStatus } from './git-status';
import { markUnreachable } from './reachability';
import { UNCOMMITTED_HASH } from './uncommitted';
import { isFullHash, isHashLike } from './commit-hash';
import type { Commit, CommitRange, CommitRangeEnd, CommitRangePage, LogOptions, StashEntry } from './types';
import { logWarning } from '../utils/log';
import { HEADS_PREFIX, REMOTES_PREFIX, stashRef, TAGS_PREFIX } from './ref-names';

/** Base `git log` pretty format shared by every log read, so each slice
 *  parses identically. Signature status (`%G?`) is deliberately absent: it
 *  forces GPG/SSH verification of every commit (issue #73). The graph fetches
 *  it lazily via getSignatureStatuses(). Names/emails use the
 *  `.mailmap`-aware %aN/%aE/%cN/%cE, as `git log`'s own output does
 *  (log.mailmap) and as `shortlog` in the stats view does. */
const BASE_LOG_FORMAT =
  '%x01%x02%x03%H%x00%h%x00%aN%x00%aE%x00%aI%x00%cN%x00%cE%x00%cI%x00%s%x00%P%x00%D%x00%b';

/** Where the whole history starts: every branch, remote branch and tag,
 *  plus HEAD itself, which a detached HEAD leaves on no branch (issue #63).
 *  Not `--all`: that also walks refs/stash (each stash's WIP, index and
 *  untracked commits) and refs/notes, which aren't history.
 *  `--ignore-missing` skips an unborn HEAD (a new repo, `checkout --orphan`),
 *  which git would otherwise reject as a bad revision. */
export const HISTORY_REFS = ['--ignore-missing', '--glob=refs/heads', '--glob=refs/remotes', '--glob=refs/tags', 'HEAD'];

/** How many commits a modal lists at a time. */
const COMMIT_RANGE_PAGE = 50;

/** The git access GitLog needs, provided by GitService. */
export interface LogGitHost {
  exec(args: string[], options?: { stdin?: string }): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  warn(what: string, err?: unknown): void;
  dedupe<T>(key: string, fn: () => Promise<T>): Promise<T>;
  getRemoteNames(): Promise<string[]>;
  stashList(): Promise<StashEntry[]>;
}

/** The arguments for every branch and tag but `refs`, and for HEAD, which can be
 *  detached. Other refs (a stash, a prefetch) aren't where a user finds a commit. */
function otherRefs(refs: readonly string[]): string[] {
  const but = (prefix: string) => refs.filter(ref => ref.startsWith(prefix)).map(ref => `--exclude=${ref.slice(prefix.length)}`);
  return [
    ...but(HEADS_PREFIX), '--branches',
    ...but(TAGS_PREFIX), '--tags',
    // A remote's HEAD only points to one of its branches, maybe to a deleted one.
    ...but(REMOTES_PREFIX), '--exclude=*/HEAD', '--remotes',
    // Just HEAD, and no error where it has no commit yet.
    '--exclude=refs/*', '--all',
  ];
}

/**
 * Reading history: the graph's log (with stash rows, reflog-only commits and
 * the uncommitted-changes row), a pinned slice from one commit, a commit
 * range, the commits an interactive rebase replays, and a lookup by hash.
 */
export class GitLog {
  constructor(private readonly git: LogGitHost) {}

  /**
   * The stash commits, read alongside the main log rather than after it. Their
   * refs are replaced by a stash badge, so no remote names are needed to parse them.
   */
  private async readStashCommits(stashes: StashEntry[]): Promise<Commit[]> {
    const stashHashes = stashes.map(s => s.hash).filter(Boolean) as string[];
    if (stashHashes.length === 0) return [];
    try {
      // Through --stdin: hundreds of stashes would overflow Windows' command line.
      return parseLog(await this.git.exec(['log', '--no-walk', `--format=${BASE_LOG_FORMAT}`, '--stdin'], { stdin: stashHashes.join('\n') + '\n' }));
    } catch (err) {
      this.git.warn('stash log error', err);
      return [];
    }
  }

  /**
   * Splice each stash in as its own row directly above its base commit, with
   * the stash badge as its only ref. Stashes whose base isn't in `commits`
   * are left out (#52). Mutates `commits`.
   */
  private insertStashRows(commits: Commit[], stashes: StashEntry[], stashCommits: Commit[]): void {
    if (stashCommits.length === 0) return;
    const stashMap = new Map(stashes.map(s => [s.hash, s]));
    const commitHashIndex = new Map<string, number>();
    for (let i = 0; i < commits.length; i++) commitHashIndex.set(commits[i].hash, i);

    const insertions: Array<{ idx: number; order: number; commit: Commit }> = [];
    for (let i = 0; i < stashCommits.length; i++) {
      const sc = stashCommits[i];
      const stash = stashMap.get(sc.hash);
      // Its badge and order go by the stash's index: without its entry
      // (stash list and log read at different moments) it is left out.
      if (!stash) continue;
      // Keep only first parent (base commit), drop index/untracked parents
      sc.parents = sc.parents.length > 0 ? [sc.parents[0]] : [];
      // Replace refs with stash badge
      sc.refs = [{ type: 'stash' as const, name: stashRef(stash.index) }];
      // Use stash message as subject
      if (stash.message) sc.subject = stash.message;
      // Insert the stash row directly above its base commit (the array is
      // newest-first, so splicing at the parent's index places the stash
      // just before — i.e. visually on top of — the commit it was created
      // from). If the base commit isn't in the loaded window yet, hide the
      // stash rather than pinning it to the top as an orphaned badge (#52):
      // `--max-count` truncates the date-ordered walk to the newest N
      // commits, so an old stash's base falls outside the window until the
      // user loads more. Once a bigger `limit` pulls the base into the
      // window, the stash reappears attached to the tree. Hidden stashes
      // stay accessible in the sidebar Stash view.
      const parentIdx = commitHashIndex.get(sc.parents[0]);
      if (parentIdx !== undefined) {
        insertions.push({ idx: parentIdx, order: stash.index, commit: sc });
      }
    }
    // One pass, not a splice per stash (each shifting the whole list): the
    // rows above each base, in list order; stashes on the same base newest
    // (stash@{0}) on top, as in `git log`.
    if (insertions.length === 0) return;
    insertions.sort((a, b) => a.idx - b.idx || a.order - b.order);
    const merged: Commit[] = [];
    let next = 0;
    for (let i = 0; i < commits.length; i++) {
      while (next < insertions.length && insertions[next].idx === i) merged.push(insertions[next++].commit);
      merged.push(commits[i]);
    }
    // In place (callers hold this array); no spread, which a 100k-row list
    // would overflow as call arguments.
    commits.length = 0;
    for (const c of merged) commits.push(c);
  }

  /** Unset falls back to topological, matching the `gitGraphPlus.graphSortOrder`
   *  default. It is also the cheap order on large repos: the commit-graph file
   *  holds generation numbers and committer dates but no author dates, so
   *  --author-date-order must read every commit object. */
  private static sortOrderFlag(sortOrder: LogOptions['sortOrder']): string {
    return sortOrder === 'author-date' ? '--author-date-order'
      : sortOrder === 'date' ? '--date-order'
      : '--topo-order';
  }

  /** The refs the graph's walk starts from. */
  private sources(options: LogOptions | undefined): string[] {
    const args: string[] = [];
    if (options?.branches && options.branches.length > 0) {
      for (const branch of options.branches) {
        this.git.assertSafeRef(branch, 'log');
        args.push(branch);
      }
    } else if (!options?.remoteFilter || options.remoteFilter.length === 0) {
      args.push(...HISTORY_REFS);
    } else {
      for (const source of options.remoteFilter) {
        if (source === LOCAL_SOURCE) {
          // HEAD, as a detached one is on no branch; an unborn one is missing.
          args.push('--ignore-missing', '--glob=refs/heads', 'HEAD');
        } else {
          args.push(`--glob=${REMOTES_PREFIX}${source}`);
        }
      }
      // Omit --glob=refs/tags when filtering: tags on reachable commits still appear via %D,
      // but tag-only commits outside the selected scope are correctly excluded.
    }
    return args;
  }

  /** What else the graph's walk starts from: the bases of stashes, and the commits only a reflog has. */
  private async extraTips(options: LogOptions | undefined): Promise<{ stashes: StashEntry[]; reflogTips: string[]; extraTips: Set<string> }> {
    // Include each stash's base commit as an extra rev-list start point so git
    // walks the stash's ancestry down to where it rejoins the main history.
    // Without this, a stash whose original branch was rebased or deleted has a
    // base commit that's unreachable from any branch/tag, so it floats orphaned
    // instead of attaching to the tree (#52). Restrict this to the unfiltered
    // log: with branch/remote filters the extra ancestry would leak commits
    // outside the requested scope.
    const unfiltered =
      (!options?.branches || options.branches.length === 0) &&
      (!options?.remoteFilter || options.remoteFilter.length === 0);

    // Resolve stashes before running the log: their base commits may become
    // extra walk start points (below). "Show reflog commits" (#64): every
    // commit the HEAD/local-branch reflogs remember becomes one too, so
    // pre-rebase/amend/reset copies show up. Neither depends on the other.
    const [stashes, reflogTips] = await Promise.all([
      this.git.stashList(),
      unfiltered && options?.includeReflog ? this.reflogTips() : Promise.resolve([]),
    ]);
    const extraTips = new Set<string>(reflogTips);
    if (unfiltered) {
      for (const s of stashes) {
        const base = s.parentHash;
        if (base && isHashLike(base)) extraTips.add(base);
      }
    }
    return { stashes, reflogTips, extraTips };
  }

  /**
   * How many commits the graph lists above `hash` under `options`, or null
   * when it isn't among the first `options.limit` of them.
   */
  async logPosition(hash: string, options: LogOptions): Promise<number | null> {
    const { extraTips } = await this.extraTips(options);
    const args = ['log', '--format=%H', ...this.sources(options), GitLog.sortOrderFlag(options.sortOrder)];
    if (options.limit) args.push(`--max-count=${options.limit}`);
    if (extraTips.size > 0) args.push('--stdin');
    args.push('--');
    const out = await (extraTips.size > 0 ? this.git.exec(args, { stdin: [...extraTips].join('\n') + '\n' }) : this.git.exec(args));
    const at = out.split('\n').indexOf(hash);
    return at < 0 ? null : at;
  }

  async log(options?: LogOptions): Promise<Commit[]> {
    const format = BASE_LOG_FORMAT;
    const args = [
      'log',
      `--format=${format}`,
      // Full ref names in %D, so parseRefs can tell local from remote branches.
      '--decorate=full',
    ];

    args.push(...this.sources(options));
    args.push(GitLog.sortOrderFlag(options?.sortOrder));

    if (options?.limit) {
      args.push(`--max-count=${options.limit}`);
    }

    // The uncommitted summary is independent of the walk, so start `git status`
    // now and let it run alongside the stash list and the log rather than after
    // them. It never rejects (failures become a warning).
    const uncommittedRow = this.uncommittedRow();

    const { stashes, reflogTips, extraTips } = await this.extraTips(options);

    // Extra start points go through --stdin: a long reflog or stash list
    // would overflow the Windows command-line limit as arguments.
    if (extraTips.size > 0) args.push('--stdin');

    // A selected branch can share its name with a working-tree path. Must come
    // after every revision option (including --stdin): anything past `--` is a path.
    args.push('--');

    const [raw, remoteNames, stashCommits] = await Promise.all([
      extraTips.size > 0 ? this.git.exec(args, { stdin: [...extraTips].join('\n') + '\n' }) : this.git.exec(args),
      this.git.getRemoteNames(),
      this.readStashCommits(stashes),
    ]);
    const commits = parseLog(raw, remoteNames);

    // Insert stash commits into the graph as separate rows
    this.insertStashRows(commits, stashes, stashCommits);

    if (reflogTips.length > 0) markUnreachable(commits);

    // The UNCOMMITTED summary row goes at the very top of the graph.
    if (commits.length > 0) {
      const row = await uncommittedRow;
      if (row) commits.unshift(row);
    }

    return commits;
  }

  /**
   * The synthetic "Uncommitted changes (N)" row shown at the top of the graph,
   * or null when the working tree and index are clean (or status fails, which
   * is reported as a warning). Used by log() and by the panel's status-only
   * refresh, which swaps just this row into the last loaded log.
   */
  async uncommittedRow(): Promise<Commit | null> {
    try {
      // `-uall` is intentional: it lists every untracked file individually
      // (instead of collapsing untracked directories like the default
      // `-unormal`) so the "Uncommitted changes (N)" summary row and the
      // staged/unstaged counts match what the detail panel shows file-for-file.
      // .gitignore is still honored, so on a normal repo this stays cheap; the
      // only pathological case is a large *non-ignored* untracked tree, which
      // is rare and which we accept in exchange for accurate counts.
      const entries = await readStatus(this.git);
      if (entries.length === 0) return null;
      const counts = changeCounts(uncommittedFiles(entries));
      return {
        hash: UNCOMMITTED_HASH,
        // None to show: the SHA column is as wide as the longest.
        abbreviatedHash: '',
        parents: [],
        refs: [],
        subject: `Uncommitted changes (${counts.total})`,
        body: '',
        uncommitted: counts,
        author: { name: '', email: '', date: '' },
        committer: { name: '', email: '', date: '' },
      };
    } catch (err) {
      this.git.warn('failed to check uncommitted status', err);
      return null;
    }
  }

  /**
   * Unique commits recorded in the HEAD and local-branch reflogs. `refs/stash`
   * is deliberately left out (its WIP/index/untracked commits already render
   * as stash rows), which is why this isn't `git log --reflog`: `--exclude`
   * doesn't apply to `--reflog`. Empty when there is no reflog to read
   * (e.g. an unborn branch), so the graph falls back to its normal content.
   */
  private async reflogTips(): Promise<string[]> {
    try {
      const raw = await this.git.exec(['log', '-g', '--format=%H', 'HEAD', '--glob=refs/heads', '--']);
      return [...new Set(raw.split('\n').map(l => l.trim()).filter(isFullHash))];
    } catch {
      return [];
    }
  }

  /**
   * Fetches one pinned slice of history starting at `hash` — the commit the
   * user asked to reveal from the reflog. The hash is the sole walk start
   * point (no `--all`, no ref globs), so this also works for dangling or
   * otherwise unreachable commits: `git log <hash>` walks the object's
   * ancestry regardless of which refs (if any) point at it.
   */
  async logPinnedCommit(
    hash: string,
    limit?: number,
    options?: Pick<LogOptions, 'sortOrder'>,
  ): Promise<Commit[]> {
    this.git.assertSafeRef(hash, 'logPinnedCommit');
    if (!isHashLike(hash, 4)) {
      throw new GitError(`Invalid commit hash: ${hash}`, null, []);
    }
    // Same format and ordering as log(), so the pinned slice lays out and
    // renders like the normal graph under the user's settings.
    const format = BASE_LOG_FORMAT;
    const args = [
      'log',
      `--format=${format}`,
      // Full ref names in %D, so parseRefs can tell local from remote branches.
      '--decorate=full',
      GitLog.sortOrderFlag(options?.sortOrder),
      `--max-count=${limit ?? 200}`,
      hash,
      '--',
    ];
    const [raw, remoteNames, stash] = await Promise.all([
      this.git.exec(args),
      this.git.getRemoteNames(),
      this.git.stashList().then(async stashes => ({ stashes, commits: await this.readStashCommits(stashes) })),
    ]);
    const commits = parseLog(raw, remoteNames);
    // Stashes based on commits in the slice show up attached, as in log().
    this.insertStashRows(commits, stash.stashes, stash.commits);
    return commits;
  }

  /** The first `limit` commits in `range`, or the ones that follow `after`. */
  async commitRange(range: CommitRange, { after, limit = COMMIT_RANGE_PAGE }: { after?: CommitRangeEnd; limit?: number } = {}): Promise<CommitRangePage> {
    let revs: string[];
    switch (range.kind) {
      case 'between':
        this.git.assertSafeRef(range.from, 'log');
        this.git.assertSafeRef(range.to, 'log');
        revs = [`${range.from}..${range.to}`];
        break;
      case 'notOnRemote':
        this.git.assertSafeRef(range.remote, 'log');
        this.git.assertSafeRef(range.to, 'log');
        revs = [range.to, '--not', `--remotes=${range.remote}`];
        break;
      case 'onlyOn':
        for (const ref of range.refs) this.git.assertSafeRef(ref, 'log');
        revs = [...range.refs, '--not', ...otherRefs(range.refs)];
        break;
      case 'rebase':
        this.git.assertSafeRef(range.onto, 'log');
        this.git.assertSafeRef(range.branch, 'log');
        // The same list predictRebase replays: git rebase drops merges and
        // commits whose patch is already upstream.
        revs = ['--no-merges', '--cherry-pick', '--right-only', `${range.onto}...${range.branch}`];
        break;
    }
    // From the last one listed, to see that it is still in its place.
    const page = after ? [`--skip=${after.count - 1}`, `--max-count=${limit + 1}`] : [`--max-count=${limit}`];
    const [raw, count, remoteNames] = await Promise.all([
      this.git.exec(['log', `--format=${BASE_LOG_FORMAT}`, '--decorate=full', '--topo-order', ...page, ...revs, '--']),
      this.git.exec(['rev-list', '--count', ...revs, '--']),
      this.git.getRemoteNames(),
    ]);
    const commits = parseLog(raw, remoteNames);
    const total = parseInt(count.trim(), 10) || 0;
    if (!after) return { commits, total };
    if (commits[0]?.hash === after.hash) return { commits: commits.slice(1), total };
    // A ref moved since: what follows here may not follow what is listed.
    return { ...await this.commitRange(range, { limit }), restarted: true };
  }

  /**
   * Get commits between base and HEAD for interactive rebase preview. A null
   * `base` lists every commit reachable from HEAD, root included (`--root`).
   */
  async getRebaseCommits(base: string | null): Promise<Commit[]> {
    if (base !== null) this.git.assertSafeRef(base, 'log');
    const args = [
      'log',
      `--format=${BASE_LOG_FORMAT}`,
      '--decorate=full',
      '--topo-order',
      '--reverse',
      // `git rebase -i` replays a linear list: merges are dropped (their
      // branch's commits stay), and a `pick` of a merge is an invalid todo line.
      '--no-merges',
      base === null ? 'HEAD' : `${base}..HEAD`,
      '--',
    ];
    const [raw, remoteNames] = await Promise.all([this.git.exec(args), this.git.getRemoteNames()]);
    return parseLog(raw, remoteNames);
  }

  async searchByHash(hash: string): Promise<Commit | null> {
    try {
      this.git.assertSafeRef(hash, 'log');
      const args = [
        'log',
        `--format=${BASE_LOG_FORMAT}`,
        '--decorate=full',
        '-1',
        hash,
        '--',
      ];
      const [raw, remoteNames] = await Promise.all([this.git.exec(args), this.git.getRemoteNames()]);
      const commits = parseLog(raw, remoteNames);
      return commits[0] ?? null;
    } catch (err) {
      logWarning('failed to get commit by hash', err);
      return null;
    }
  }
}
