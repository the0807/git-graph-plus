import { safeRemoteUrl, shortRemoteUrl } from '../../../src/git/remote-address';
import { splitUpstreamRef } from '../../../src/git/upstream-ref';
import { t } from './i18n/index.svelte';
import { refLabel, type CloudMark } from './ref-badge';
import { branchStore } from './stores/branches.svelte';
import type { Ref, RemoteInfo } from './types';

const find = (name: string) => branchStore.remotes.find(r => r.name === name);

/** The address of a remote for a tooltip, both of them when it pushes elsewhere. */
export function addressText({ fetchUrl, pushUrl }: Pick<RemoteInfo, 'fetchUrl' | 'pushUrl'>): string {
  const fetch = safeRemoteUrl(fetchUrl);
  return pushUrl && pushUrl !== fetchUrl
    ? t('manageRemotes.fetchPushUrls', { fetch, push: safeRemoteUrl(pushUrl) })
    : fetch;
}

/** The same by name; '' for a remote that isn't configured (any more). */
export function remoteAddress(name: string): string {
  const remote = find(name);
  return remote ? addressText(remote) : '';
}

/** `text` with the remote's address on the line below. */
export function withRemoteAddress(text: string, remote: string): string {
  return [text, remoteAddress(remote)].filter(Boolean).join('\n');
}

/** A remote branch (`origin/main`) with its remote's address on the line below. */
export function remoteBranchTip(branch: string): string {
  return withRemoteAddress(branch, remoteOf(branch));
}

/** What a badge's cloud mark stands for: the upstream, or the tag's remotes. */
export function cloudLabel(cloud: CloudMark): string {
  return 'upstream' in cloud ? cloud.upstream : cloud.tagOn.join(', ');
}

/** The same with the addresses. */
export function cloudTip(cloud: CloudMark): string {
  return 'upstream' in cloud ? remoteBranchTip(cloud.upstream) : cloud.tagOn.map(remote => withRemoteAddress(remote, remote)).join('\n');
}

/**
 * How a remote branch (`origin/main`) is written beside a cloud, which says it
 * is remote: without its remote while that is the only one. A branch left
 * behind by a removed remote keeps it. Text without the icon names it in full.
 */
export function remoteBranchLabel(branch: string): string {
  const { remotes } = branchStore;
  const only = remotes.length === 1 ? `${remotes[0].name}/` : null;
  return only && branch.startsWith(only) ? branch.slice(only.length) : branch;
}

/** How a ref is written on its badge. */
export function badgeLabel(ref: Ref): string {
  return ref.type === 'remote-branch' ? remoteBranchLabel(refLabel(ref)) : ref.name;
}

/** The short address of a remote, to go beside its name. */
export function remoteHint(name: string): string {
  return shortRemoteUrl(safeRemoteUrl(find(name)?.fetchUrl ?? ''));
}

/** Remotes as the options of a ColorSelect. */
export function remoteOptions(names: readonly string[]) {
  return names.map(name => ({ value: name, label: name, color: '', hint: remoteHint(name) }));
}

/** The choice of every remote: no remote has an empty name. */
export const ALL_REMOTES = '';

/** The same with every remote as the first choice. */
export function remoteOptionsWithAll(names: readonly string[]) {
  return [{ value: ALL_REMOTES, label: t('fetch.allRemotes'), color: '' }, ...remoteOptions(names)];
}

/** Remote branches as the options of a ColorSelect. */
export function remoteBranchOptions(branches: readonly string[]) {
  return branches.map(name => ({ value: name, label: remoteBranchLabel(name), color: '', icon: 'codicon-cloud', hint: remoteHint(remoteOf(name)) }));
}

function remoteOf(branch: string): string {
  return splitUpstreamRef(branch, branchStore.remotes.map(r => r.name)).remote;
}
