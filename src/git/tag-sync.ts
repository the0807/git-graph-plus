import { logWarning } from '../utils/log';
import { mapLimit } from '../utils/map-limit';
import { pathBatches } from '../utils/path-batches';
import { isFullHash } from './commit-hash';
import { hasControlChars } from './control-chars';
import { GitError } from './git-error';
import { parseConfigValues } from './git-flow';
import type { GitHost } from './git-host';
import { NEVER_ASK } from './never-ask';
import { TAGS_PREFIX, tagRef } from './ref-names';
import type { TagClash, TagCommit, TagReplacement } from './types';

/** The git access TagSync needs, provided by GitService. */
export type TagSyncGitHost = Pick<GitHost, 'exec' | 'assertSafeRef' | 'getRemoteNames' | 'dedupe'>;

const REMOTES_AT_ONCE = 4;
/** A remote that takes longer is left to the fetch, which has more time. */
const LS_REMOTE_TIMEOUT_MS = 20_000;
/** For a look nobody asked for: on a server, each takes one of a few shells. */
const QUIET_REMOTES_AT_ONCE = 2;
const OBJECTS_TIMEOUT_MS = 40_000;

/**
 * Compares the tags with those of the remotes. The ones a remote has on another
 * object are found before a fetch, which would leave them alone, and those the
 * user picks take the remote's.
 */
export class TagSync {
  constructor(private readonly git: TagSyncGitHost) {}

  /** `remote`, or every remote, without those the user's config keeps tags out
   *  of (`remote.<name>.tagOpt = --no-tags`). */
  async remotesTakingTags(remote?: string): Promise<string[]> {
    const [names, config] = await Promise.all([
      remote ? [remote] : this.git.getRemoteNames(),
      // It fails when no remote has the setting.
      this.git.exec(['config', '-z', '--get-regexp', '^remote\\..*\\.tagopt$']).then(parseConfigValues, () => new Map<string, string>()),
    ]);
    return names.filter(name => config.get(`remote.${name}.tagopt`) !== '--no-tags');
  }

  /**
   * The local tags that `remote`, or any remote, has on another object. It
   * never asks for a login. Fails when a remote could not be read and the
   * others have no such tag: then it isn't known whether there is one.
   */
  async clashes(remote?: string): Promise<TagClash[]> {
    if (remote) this.git.assertSafeRef(remote, 'ls-remote');
    return this.git.dedupe(`tagClashes:${remote ?? ''}`, () => this.findClashes(remote));
  }

  private async findClashes(remote?: string): Promise<TagClash[]> {
    const [locals, remotes] = await Promise.all([this.localTags(), this.remotesTakingTags(remote)]);
    if (locals.size === 0) return [];
    let failure: unknown;
    const found = await mapLimit(remotes, REMOTES_AT_ONCE, async name => {
      try {
        const theirs = parseTags(await this.git.exec(['ls-remote', '--tags', '--refs', name], { timeout: LS_REMOTE_TIMEOUT_MS }), '\t');
        return { name, tags: [...theirs].filter(([tag, oid]) => locals.has(tag) && locals.get(tag) !== oid) };
      } catch (err) {
        failure = err;
        logWarning('reading the tags of a remote failed', err);
        return { name, tags: [] };
      }
    });
    const clashing = found.filter(({ tags }) => tags.length > 0);
    if (clashing.length === 0) {
      if (failure) throw failure;
      return [];
    }
    await mapLimit(clashing, REMOTES_AT_ONCE, ({ name, tags }) => this.getObjects(name, tags));
    const commits = await this.commitsOf([...new Set(clashing.flatMap(({ tags }) => tags.flatMap(([tag, oid]) => [locals.get(tag)!, oid])))]);
    const byTag = new Map<string, TagClash>();
    for (const { name, tags } of clashing) {
      for (const [tag, oid] of tags) {
        const localOid = locals.get(tag)!;
        const clash = byTag.get(tag) ?? { name: tag, local: { oid: localOid, commit: commits.get(localOid) ?? null }, remotes: [] };
        clash.remotes.push({ remote: name, oid, commit: commits.get(oid) ?? null });
        byTag.set(tag, clash);
      }
    }
    return [...byTag.values()];
  }

  /**
   * The local tags each of `names` has on the same object, null for a remote that
   * could not be read, and the tags that were compared. For a look the user
   * didn't ask for, so it shows no login.
   */
  async onRemotes(names: readonly string[]): Promise<{ compared: string[]; remotes: Array<{ remote: string; tags: string[] | null }> }> {
    for (const name of names) this.git.assertSafeRef(name, 'ls-remote');
    const locals = await this.localTags();
    if (locals.size === 0) return { compared: [], remotes: [] };
    const remotes = await mapLimit(names, QUIET_REMOTES_AT_ONCE, async remote => {
      try {
        const theirs = parseTags(await this.git.exec([...NEVER_ASK.args, 'ls-remote', '--tags', '--refs', remote], { env: NEVER_ASK.env, timeout: LS_REMOTE_TIMEOUT_MS }), '\t');
        return { remote, tags: [...locals].filter(([tag, oid]) => theirs.get(tag) === oid).map(([tag]) => tag) };
      } catch (err) {
        logWarning('reading the tags of a remote failed', err);
        return { remote, tags: null };
      }
    });
    return { compared: [...locals.keys()], remotes };
  }

  private async localTags(): Promise<Map<string, string>> {
    return parseTags(await this.git.exec(['for-each-ref', '--format=%(objectname) %(refname)', TAGS_PREFIX]), ' ');
  }

  /** Downloads what a remote's tags are on, without changing any ref, so that
   *  their commits can be shown. */
  private async getObjects(remote: string, tags: Array<[string, string]>): Promise<void> {
    for (const batch of pathBatches(tags.map(([tag]) => tagRef(tag)))) {
      try {
        await this.git.exec(['fetch', '--no-tags', '--no-prune', '--no-write-fetch-head', '--no-recurse-submodules', remote, ...batch], { timeout: OBJECTS_TIMEOUT_MS });
      } catch (err) {
        // The tags are still told apart, only without their commits.
        logWarning("reading the commits of a remote's tags failed", err);
        return;
      }
    }
  }

  /** The commit each object is, or is a tag of. One that isn't here, or is on
   *  something else than a commit, has none. */
  private async commitsOf(oids: string[]): Promise<Map<string, TagCommit>> {
    const checked = await this.git.exec(['cat-file', '--batch-check=%(objectname)'], { stdin: oids.map(oid => `${oid}^{commit}\n`).join('') });
    // One line per object, in the order asked.
    const hashes = checked.split('\n').slice(0, oids.length).map(line => (isFullHash(line) ? line : null));
    const known = [...new Set(hashes.filter(hash => hash !== null))];
    if (known.length === 0) return new Map();
    const log = await this.git.exec(
      ['log', '--no-walk=unsorted', '--stdin', '--format=%H%x00%s%x00%an%x00%ae%x00%aI%x00%cI'],
      { stdin: known.map(hash => `${hash}\n`).join('') },
    );
    const commits = new Map(log.split('\n').filter(Boolean).map((line): [string, TagCommit] => {
      const [hash, subject, author, authorEmail, authorDate, committerDate] = line.split('\0');
      return [hash, { hash, subject, author, authorEmail, authorDate, committerDate }];
    }));
    const byOid = new Map<string, TagCommit>();
    oids.forEach((oid, i) => {
      const commit = commits.get(hashes[i] ?? '');
      if (commit) byOid.set(oid, commit);
    });
    return byOid;
  }

  /** Puts each tag on what the remote had it on. All of them or none: git
   *  refuses when one is no longer where the user saw it. */
  async replace(tags: readonly TagReplacement[]): Promise<void> {
    for (const { name, from, to } of tags) {
      if (!name || hasControlChars(name) || !isFullHash(from) || !isFullHash(to)) throw new GitError('Invalid tag to replace', null, []);
    }
    await this.git.exec(['update-ref', '--stdin', '-z'], {
      stdin: tags.map(({ name, from, to }) => `update ${tagRef(name)}\0${to}\0${from}\0`).join(''),
    });
  }
}

/** `<oid><separator><full ref>` lines, by tag name. */
function parseTags(out: string, separator: string): Map<string, string> {
  return new Map(out.split('\n').filter(Boolean).map((line): [string, string] => {
    const at = line.indexOf(separator);
    return [line.slice(at + 1 + TAGS_PREFIX.length), line.slice(0, at)];
  }));
}
