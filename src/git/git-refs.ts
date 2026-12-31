import { isLocalBranch } from './branch-kind';
import { logWarning } from '../utils/log';
import { parseBatchCheck } from './cat-file';
import { readConfigValue } from './config-value';
import type { GitHost } from './git-host';
import { parseBranches, parseConfiguredUrls, parseRemotes, parseStashList, parseTags } from './git-parser';
import { remoteBranchRef } from './ref-names';
import { mainRemote } from './upstream-ref';
import type { BranchInfo, HeadInfo, RemoteInfo, StashEntry, TagInfo } from './types';

/** The refs, remotes and stashes the other modules share. */
export class GitRefs {
  // `git remote` output per repo path, shared by every instance (the sidebar
  // and the panel each own one): a remote added or removed through either
  // drops the list for both. `reads` holds the call in flight.
  private static remoteNames = {
    cache: new Map<string, { names: string[]; time: number }>(),
    reads: new Map<string, Promise<string[]>>(),
  };
  private static readonly REMOTE_NAMES_TTL_MS = 30_000;

  constructor(private readonly git: GitHost, private readonly repoKey: string) {}

  /**
   * The subset of `refs` that still name a commit, in their order, from one
   * `git cat-file --batch-check`. A graph branch filter can outlive its
   * branch (deleted or renamed, here or in a terminal), and `git log` fails
   * outright on one unknown revision.
   */
  async existingRefs(refs: string[]): Promise<string[]> {
    const names = refs.filter(r => typeof r === 'string' && r.length > 0 && !/[\r\n]/.test(r));
    if (names.length === 0) return [];
    const out = await this.git.exec(['cat-file', '--batch-check'], { stdin: names.join('\n') + '\n' });
    const found = parseBatchCheck(out, names.length);
    return names.filter((_, i) => found[i] !== null);
  }

  /** The full hashes of the commits `refs` name, a tag's being the commit it
   *  points at. One that names none is left out. */
  async commitHashes(refs: string[]): Promise<string[]> {
    const names = refs.filter(r => r.length > 0 && !/[\r\n]/.test(r));
    if (names.length === 0) return [];
    const out = await this.git.exec(['cat-file', '--batch-check'], { stdin: names.map(r => `${r}^{commit}\n`).join('') });
    const lines = out.split('\n');
    return parseBatchCheck(out, names.length).flatMap((found, i) => (found ? [lines[i].split(' ', 1)[0]] : []));
  }

  invalidateRemoteNames(): void {
    GitRefs.remoteNames.cache.delete(this.repoKey);
    // A read already running may have seen the old list; don't let it land.
    GitRefs.remoteNames.reads.delete(this.repoKey);
  }

  async getRemoteNames(): Promise<string[]> {
    const { cache, reads } = GitRefs.remoteNames;
    const hit = cache.get(this.repoKey);
    if (hit && Date.now() - hit.time < GitRefs.REMOTE_NAMES_TTL_MS) return hit.names;
    // Concurrent callers share one `git remote` process.
    const running = reads.get(this.repoKey);
    if (running) return running;
    const read: Promise<string[]> = this.readRemoteNames(() => reads.get(this.repoKey) === read);
    reads.set(this.repoKey, read);
    return read;
  }

  /** One `git remote` run. `isCurrent` says whether no invalidation happened
   *  meanwhile, so a list read before a remote change is never cached. */
  private async readRemoteNames(isCurrent: () => boolean): Promise<string[]> {
    const { cache, reads } = GitRefs.remoteNames;
    try {
      const names = (await this.git.exec(['remote'])).trim().split('\n').filter(Boolean);
      if (isCurrent()) cache.set(this.repoKey, { names, time: Date.now() });
      return names;
    } catch (err) {
      this.git.warn('failed to get remote names', err);
      return [];
    } finally {
      if (isCurrent()) reads.delete(this.repoKey);
    }
  }

  /** The remote git's own config prefers where several would do
   *  (`checkout.defaultRemote`), or null when it names none. */
  async preferredRemote(): Promise<string | null> {
    return this.git.dedupe('preferredRemote', () => readConfigValue(this.git, 'checkout.defaultRemote'));
  }

  /** Local and remote branches, with each local branch's upstream and how far it is ahead/behind. */
  async branches(): Promise<BranchInfo[]> {
    return this.git.dedupe('branches', async () => {
      // for-each-ref rather than `git branch -a`: the latter also prints the
      // HEAD state as a pseudo-branch ("(HEAD detached at …)", "(no branch,
      // rebasing main)"), which is display text, not a ref. HEAD state comes
      // from head() instead.
      const [raw, remoteNames] = await Promise.all([
        this.git.exec([
          'for-each-ref',
          '--format=%(HEAD)%(refname)%00%(objectname:short)%00%(upstream)%00%(upstream:track,nobracket)%00%(push:remotename)%00%(symref)%00%(push)',
          'refs/heads', 'refs/remotes',
        ]),
        this.git.getRemoteNames(),
      ]);
      return parseBranches(raw, remoteNames);
    });
  }

  /**
   * Where HEAD points: its full hash, and whether it is detached (also true
   * while a rebase or bisect is in progress). An unborn HEAD (no commits yet)
   * reports `{ detached: false, hash: '' }`.
   */
  async head(): Promise<HeadInfo> {
    return this.git.dedupe('head', async () => {
      try {
        const out = await this.git.exec(['rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD']);
        const [hash = '', ref = ''] = out.trim().split('\n');
        return { detached: ref.trim() === 'HEAD', hash: hash.trim() };
      } catch {
        return { detached: false, hash: '' };
      }
    });
  }

  /**
   * Resolve the repository's default ("main") branch as a local branch name.
   * Tries the main remote's HEAD first (e.g. refs/remotes/origin/main → "main") and only
   * accepts it if that local branch exists, then falls back to the first of
   * main / master / develop that exists locally. Returns null if none match.
   */
  async defaultBranch(): Promise<string | null> {
    // Read the full name: `--short` turns into `remotes/origin/main` when a
    // local branch `origin/main` exists, and cutting that at the first '/'
    // picked the wrong branch. No remote HEAD configured reads as ''.
    const remote = mainRemote(...await Promise.all([this.git.getRemoteNames(), this.preferredRemote()]));
    const [branches, ref] = await Promise.all([
      this.git.branches(),
      remote ? this.git.exec(['symbolic-ref', remoteBranchRef(remote, 'HEAD')]).then(out => out.trim(), () => '') : '',
    ]);
    const locals = new Set(branches.filter(isLocalBranch).map(b => b.name));
    const prefix = remote && remoteBranchRef(remote, '');
    const name = prefix && ref.startsWith(prefix) ? ref.slice(prefix.length) : '';
    if (name && locals.has(name)) return name;
    for (const candidate of ['main', 'master', 'develop']) {
      if (locals.has(candidate)) return candidate;
    }
    return null;
  }

  async tags(): Promise<TagInfo[]> {
    return this.git.dedupe('tags', async () => {
      const raw = await this.git.exec([
        // --no-column: column.ui=always would lay the records out side by side.
        'tag', '-l', '--no-column', '--sort=-creatordate',
        // lstrip, not :short: a tag sharing its name with a branch would read `tags/v1`.
        '--format=%(refname:lstrip=2)%00%(if)%(*objectname:short)%(then)%(*objectname:short)%(else)%(objectname:short)%(end)%00%(objecttype)%00%(contents:subject)%00%(contents:body)%01%02%03',
      ]);
      return parseTags(raw);
    });
  }

  async remotes(): Promise<RemoteInfo[]> {
    return this.git.dedupe('remotes', async () => {
      const [raw, config] = await Promise.all([
        this.git.exec(['remote', '-v']),
        // Fails when there is none.
        this.git.exec(['config', '-z', '--get-regexp', '^remote\\..*\\.url$']).catch(() => ''),
      ]);
      const configured = parseConfiguredUrls(config);
      return parseRemotes(raw).map(remote => {
        const configuredUrl = configured.get(remote.name);
        return configuredUrl && configuredUrl !== remote.fetchUrl ? { ...remote, configuredUrl } : remote;
      });
    });
  }

  async stashList(): Promise<StashEntry[]> {
    return this.git.dedupe('stashList', async () => {
      try {
        const raw = await this.git.exec([
          'stash', 'list', '--format=%gd%x00%gs%x00%aI%x00%P%x00%H',
        ]);
        return parseStashList(raw);
      } catch (err) {
        logWarning('failed to list stashes', err);
        return [];
      }
    });
  }
}
