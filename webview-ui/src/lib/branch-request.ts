import { isOver } from '../../../src/pipelines/request-state';
import type { PlacedRequest, RequestNote, RequestState } from '../../../src/pipelines/types';
import { trackedOnRemote } from '../../../src/git/upstream-ref';
import { t, type I18nKey } from './i18n/index.svelte';
import { branchStore } from './stores/branches.svelte';
import { commitStore } from './stores/commits.svelte';
import { pipelineStore } from './stores/pipelines.svelte';
import { pullRequestStore } from './stores/pull-requests.svelte';
import { uiStore } from './stores/ui.svelte';
import type { Ref } from './types';

/** Where the branch a badge stands for is on a remote; null for no branch, or one that isn't. */
function onRemote(ref: Ref): { remote: string; branch: string } | null {
  if (ref.type === 'remote-branch') return { remote: ref.remote, branch: ref.name };
  if (ref.type !== 'head' && ref.type !== 'branch') return null;
  return trackedOnRemote(branchStore.localBranch(ref.name), branchStore.remotes.map(remote => remote.name));
}

/** The pull request to show on the badge of `ref`, which is on the commit `hash`. */
export function requestOf(ref: Ref, hash: string): PlacedRequest | null {
  const place = uiStore.showPullRequests ? onRemote(ref) : null;
  return place && pullRequestStore.of(place.remote, place.branch, hash);
}

/** The badge of `ref` is in view: find its pull request. Returns how to say that it is gone. */
export function wantRequest(ref: Ref, hash: string): () => void {
  const place = uiStore.showPullRequests ? onRemote(ref) : null;
  return place ? pullRequestStore.want(place.remote, place.branch, hash) : () => {};
}

/** A shape of its own for each: not everyone tells the colors apart. */
const ICONS = {
  open: 'git-pull-request', draft: 'git-pull-request-draft', merged: 'git-pull-request-done', closed: 'git-pull-request-closed',
  conflicts: 'git-branch-conflicts', 'changes-requested': 'comment-unresolved',
} as const satisfies Record<RequestState | RequestNote, string>;

/** What its icon stands for: what is to be done, conflicts first, before how it stands. */
export function requestLook({ state, notes }: PlacedRequest): { shows: RequestState | RequestNote; icon: string } {
  const shows = (['conflicts', 'changes-requested'] as const).find(note => notes.includes(note)) ?? state;
  return { shows, icon: ICONS[shows] };
}

const NOTES: Readonly<Record<RequestNote, I18nKey>> = {
  'changes-requested': 'pullRequest.changesRequested', conflicts: 'pullRequest.conflicts',
};

/** How the pipelines of its last commit went, as that commit's row shows it;
 *  null while that isn't known, or no longer matters. */
function pipelinesOf({ state, hash }: PlacedRequest): string | null {
  if (!uiStore.showPipelineStatus || isOver(state)) return null;
  const commit = commitStore.getCommit(hash);
  const result = commit && pipelineStore.covers(commit.committer.date) ? pipelineStore.stateOf(hash) : null;
  return result && t('pipelines.iconLabel', { state: t(`pipelines.state.${result}`) });
}

/** Its number and title, and below them how it stands. */
export function requestTip(request: PlacedRequest): string {
  const { number, title, state, notes } = request;
  const standing = [...(state === 'open' ? [] : [t(`pullRequest.${state}`)]), ...notes.map(note => t(NOTES[note]))];
  return [`${number} ${title}`, ...(standing.length > 0 ? [standing.join(' · ')] : []), ...[pipelinesOf(request) ?? []].flat()].join('\n');
}
