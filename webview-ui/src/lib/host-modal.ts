import type { ShowModalPayload } from '../../../src/utils/message-bus';
import { modalStore } from './stores/modals.svelte';
import { branchStore } from './stores/branches.svelte';
import { getVsCodeApi } from './vscode-api';
import { openPushFlow } from './push-flow';
import { openPullFlow } from './pull-flow';

/** Open the modal the extension asked for (a sidebar or command action). */
export function openHostModal(payload: ShowModalPayload): void {
  switch (payload.modal) {
    case 'deleteBranch': modalStore.openDeleteBranch(payload.branchName); break;
    case 'deleteTag': modalStore.openDeleteTag(payload.tagName); break;
    case 'stashDrop': modalStore.openStashDrop(payload.index, payload.message); break;
    case 'stashBranch': modalStore.openStashBranch(payload.index, payload.message); break;
    case 'stashPop': modalStore.openStashApply(payload.index, payload.message, true); break;
    case 'renameBranch': modalStore.openRenameBranch(payload.branchName); break;
    case 'setUpstream': modalStore.openSetUpstream(payload.branchName, payload.upstream); break;
    case 'mergeBranch': modalStore.openMerge(payload.branchName, branchStore.currentBranchLabel); break;
    case 'createBranch': modalStore.openCreateBranch('HEAD'); break;
    case 'createTag': modalStore.openCreateTag('HEAD'); break;
    case 'stashSave': modalStore.openStashSave(); break;
    case 'checkoutRemote': modalStore.openCheckoutRemote(payload.remoteName, payload.localName); break;
    case 'deleteRemoteTag': modalStore.openDeleteRemoteTag(payload.tagName); break;
    case 'pushTag': modalStore.openPushTag(payload.tagName, branchStore.remotes[0]?.name ?? 'origin'); break;
    case 'pushAllTags': modalStore.openPushTag(null, branchStore.remotes[0]?.name ?? 'origin'); break;
    // The details come from the extension, which opens the modal when they land.
    case 'tagDetails': getVsCodeApi().postMessage({ type: 'showTagDetails', payload: { name: payload.tagName } }); break;
    case 'deleteRemoteBranch': modalStore.openDeleteRemoteBranch(payload.remote, payload.name); break;
    case 'removeWorktree': modalStore.openRemoveWorktree(payload.path, payload.branch); break;
    case 'addWorktree': modalStore.openAddWorktree(payload.defaultPath, payload.startPoint); break;
    case 'fetch': modalStore.openFetch(); break;
    case 'pull': openPullFlow(); break;
    case 'push': openPushFlow(); break;
    case 'manageRemotes': modalStore.openManageRemotes(); break;
    default: {
      // A new modal kind fails to compile here until it is handled.
      const unhandled: never = payload;
      void unhandled;
    }
  }
}
