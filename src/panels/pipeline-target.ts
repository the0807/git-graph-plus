import { findCurrentBranch, isRemoteBranch } from '../git/branch-kind';
import type { GitService } from '../git/git-service';
import { REMOTES_PREFIX, tagRef } from '../git/ref-names';
import type { BranchData } from '../git/types';
import { mainRemote, trackedOnRemote } from '../git/upstream-ref';
import { parseRemoteHost } from '../git/commit-link-rules';
import { projectFor } from '../pipelines/project';
import type { IsTag, Project } from '../pipelines/types';

/** A repository's remotes, as far as pipelines go. */
export interface PipelineRemotes {
  projects: Map<string, Project>;
  /** The host of a remote that has none we can read; '' without remotes. */
  otherHost: string;
}

async function readPipelineRemotes(git: GitService, names: readonly string[], preferred: string | null | undefined, forgeHosts: unknown): Promise<PipelineRemotes> {
  // A remote without a URL has no pipelines.
  const urls = await Promise.all(names.map(name => git.getRemoteWebSourceUrl(name).catch(() => '')));
  const projects = new Map<string, Project>();
  names.forEach((name, i) => {
    const project = projectFor(urls[i], forgeHosts);
    if (project) projects.set(name, project);
  });
  const main = mainRemote(names, preferred);
  const url = main === null ? '' : urls[names.indexOf(main)];
  return { projects, otherHost: parseRemoteHost(url)?.host ?? url };
}

/** Reads them again only when the remotes, the preferred one or the hosts the
 *  user named changed. One per repository. */
export class RemoteReader {
  private last: { key: string; read: Promise<PipelineRemotes> } | null = null;

  read(git: GitService, { remotes = [], preferredRemote }: Partial<Pick<BranchData, 'remotes' | 'preferredRemote'>>, forgeHosts: unknown): Promise<PipelineRemotes> {
    const key = JSON.stringify([remotes, preferredRemote, forgeHosts]);
    if (this.last?.key !== key) {
      this.last = { key, read: readPipelineRemotes(git, remotes.map(r => r.name), preferredRemote, forgeHosts) };
    }
    return this.last.read;
  }
}

/** The remote to show: the current branch's, else the main one, among those with pipelines. */
export function defaultPipelineRemote({ branches, remotes, preferredRemote }: BranchData, supported: readonly string[]): string | null {
  const remote = trackedOnRemote(findCurrentBranch(branches), remotes.map(r => r.name))?.remote;
  return remote && supported.includes(remote) ? remote : mainRemote(supported, preferredRemote);
}

/**
 * The commit whose pipelines the user waits for: the current branch's, or,
 * with commits that weren't pushed, the last one that was. `ref` names it to
 * git and `hash` is short. Null when the branch isn't on a remote.
 */
export function pushedTip({ head, branches }: BranchData): { ref: string; hash: string } | null {
  const current = findCurrentBranch(branches);
  const upstream = current?.upstream && branches.find(b => isRemoteBranch(b) && b.name === current.upstream);
  if (upstream && current.ahead > 0) return { ref: REMOTES_PREFIX + upstream.name, hash: upstream.hash };
  if (upstream) return { ref: 'HEAD', hash: current.hash };
  const pushed = head.hash && branches.find(b => isRemoteBranch(b) && head.hash.startsWith(b.hash));
  return pushed ? { ref: 'HEAD', hash: pushed.hash } : null;
}

/** The names of a remote's branches, and of the tags, as the forge has them. */
export function refNames({ branches, tags }: BranchData, remote: string): string[] {
  return [...branches.filter(b => b.remote === remote).map(b => b.name.slice(remote.length + 1)), ...tags.map(tag => tag.name)];
}

/** Changes when something was pushed or fetched, another branch checked out, or the remotes or the preferred one changed. */
export function remoteState(refs: BranchData): string {
  return JSON.stringify([refs.branches.filter(isRemoteBranch).map(b => [b.name, b.hash]), pushedTip(refs)?.hash ?? '', refs.remotes, refs.preferredRemote]);
}

/** The remote branches and tags that are new or moved, as full refs: what a
 *  push from anywhere on this computer leaves, or a fetch, which looks the
 *  same. Of a tag only its creation shows, not its push. */
export function movedRefs(before: BranchData, after: BranchData): string[] {
  const refs = ({ branches, tags }: BranchData) => new Map([
    ...branches.filter(isRemoteBranch).map(b => [REMOTES_PREFIX + b.name, b.hash] as const),
    ...tags.map(tag => [tagRef(tag.name), tag.hash] as const),
  ]);
  const known = refs(before);
  return [...refs(after)].filter(([ref, hash]) => known.get(ref) !== hash).map(([ref]) => ref);
}

/** Tells tags from branches by the refs here: the forges' lists don't say. */
export function tagTest(refs: () => BranchData | null): IsTag {
  return (ref, hash) => {
    const { tags = [], branches = [] } = refs() ?? {};
    const tag = tags.find(t => t.name === ref);
    // Named like a branch too: the commit decides.
    return !!tag && (hash.startsWith(tag.hash) || !branches.some(b => b.name === ref || (b.remote && b.name === `${b.remote}/${ref}`)));
  };
}
