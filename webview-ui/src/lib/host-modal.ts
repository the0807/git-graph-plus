import type { ShowModalPayload, StashTarget } from '../../../src/utils/message-bus';
import { modalStore } from './stores/modals.svelte';
import { branchStore } from './stores/branches.svelte';
import { getVsCodeApi } from './vscode-api';
import { checkoutRemoteBranch } from './checkout-flow';
import { openPushFlow } from './push-flow';
import { openPullFlow } from './pull-flow';
import { openFetchFlow } from './fetch-flow';

/** Open the modal the extension asked for (a sidebar or command action). */
export function openHostModal(payload: ShowModalPayload): void {
  switch (payload.modal) {
    case 'deleteBranch': modalStore.openDeleteBranch(payload.branchName); break;
    case 'deleteTag': modalStore.openDeleteTag(payload.tagName); break;
    case 'stashDrop': modalStore.openStashDrop(stashOf(payload)); break;
    case 'stashBranch': modalStore.openStashBranch(stashOf(payload)); break;
    case 'stashPop': modalStore.openStashApply(stashOf(payload), true); break;
    case 'renameBranch': modalStore.openRenameBranch(payload.branchName); break;
    case 'setUpstream':
      if (branchStore.remotes.length === 0) modalStore.openNoRemotesError();
      else modalStore.openSetUpstream(payload.branchName, payload.upstream);
      break;
    case 'mergeBranch': modalStore.openMerge(payload.ref, branchStore.currentBranchLabel); break;
    case 'rebaseBranch': modalStore.openRebase(payload.ref); break;
    case 'createBranch': modalStore.openCreateBranch('HEAD'); break;
    case 'cleanUpBranches': modalStore.openCleanUpBranches(); break;
    case 'createTag': modalStore.openCreateTag('HEAD'); break;
    case 'stashSave': modalStore.openStashSave(); break;
    case 'checkoutRemote': checkoutRemoteBranch(payload.remoteName, payload.localName); break;
    case 'deleteRemoteTag': modalStore.openDeleteRemoteTag(payload.tagName); break;
    case 'pushTag': openPushTag(payload.tagName); break;
    case 'pushAllTags': openPushTag(null); break;
    // The details come from the extension, which opens the modal when they land.
    case 'tagDetails': getVsCodeApi().postMessage({ type: 'showTagDetails', payload: { name: payload.tagName } }); break;
    case 'deleteRemoteBranch': modalStore.openDeleteRemoteBranch(payload.remote, payload.name); break;
    case 'removeWorktree': modalStore.openRemoveWorktree(payload.path, payload.branch); break;
    case 'addWorktree': modalStore.openAddWorktree(payload.defaultPath, payload.startPoint); break;
    case 'fetch': openFetchFlow(); break;
    case 'pull': openPullFlow(payload.branch); break;
    case 'push': openPushFlow(payload.branch); break;
    case 'manageRemotes': modalStore.openManageRemotes(); break;
    default: {
      // A new modal kind fails to compile here until it is handled.
      const unhandled: never = payload;
      void unhandled;
    }
  }
}

function stashOf({ hash, index, message }: StashTarget): StashTarget {
  return { hash, index, message };
}

/** Push one tag (or all, for null) to the remote preselected for a push, or open the
 *  no-remotes notice when there is none to push to. */
function openPushTag(tagName: string | null): void {
  const remote = branchStore.currentPushRemote;
  if (remote) modalStore.openPushTag(tagName, remote);
  else modalStore.openNoRemotesError();
}
