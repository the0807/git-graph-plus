import { remoteForge } from '../git/commit-link-rules';
import type { LocalBranch, RemoteInfo } from '../git/types';
import { mainRemote, trackedOnRemote } from '../git/upstream-ref';
import { readCommitLinkSettings } from './config';

/** `remotes`, those on GitLab marked: its pull requests are merge requests. */
export function withForgeTerms(remotes: readonly RemoteInfo[]): RemoteInfo[] {
  if (remotes.length === 0) return [];
  const { forgeHosts } = readCommitLinkSettings();
  return remotes.map(r => (remoteForge(r.fetchUrl, forgeHosts)?.forge === 'gitlab' ? { ...r, mergeRequests: true } : r));
}

/** Whether a local branch would get a merge request: where it is pushed, else the main remote, decides. */
export function getsMergeRequest(branch: Pick<LocalBranch, 'upstream' | 'upstreamIsLocal'>, remotes: readonly RemoteInfo[]): boolean {
  const names = remotes.map(r => r.name);
  const remote = trackedOnRemote(branch, names)?.remote;
  const name = remote && names.includes(remote) ? remote : mainRemote(names);
  return remotes.some(r => r.name === name && r.mergeRequests === true);
}
