<script lang="ts">
  import { branchStore } from '../../../lib/stores/branches.svelte';
  import { modalStore } from '../../../lib/stores/modals.svelte';
  import { uiStore } from '../../../lib/stores/ui.svelte';
  import { getVsCodeApi } from '../../../lib/vscode-api';
  import AddRemoteModal from '../AddRemoteModal.svelte';
  import FetchModal from '../FetchModal.svelte';
  import ManageRemotesModal from '../ManageRemotesModal.svelte';
  import NoRemotesErrorModal from '../NoRemotesErrorModal.svelte';
  import PullModal from '../PullModal.svelte';
  import PushModal from '../PushModal.svelte';

  // Fetch, pull, push and the remotes.

  const vscode = getVsCodeApi();

  // Push is opened only on a branch (openPushFlow). A checkout to a detached
  // HEAD while it is open leaves no branch to push: close it.
  $effect(() => {
    if (modalStore.push.show && !branchStore.currentBranch) modalStore.closePush();
  });
  // Pull likewise needs a branch with an upstream (openPullFlow).
  $effect(() => {
    if (modalStore.pull.show && !branchStore.currentBranch?.upstream) modalStore.closePull();
  });
</script>

{#if modalStore.fetch.show}
  <FetchModal
    remotes={branchStore.remotes}
    initialRemote={modalStore.fetch.remote}
    onClose={() => { modalStore.closeFetch(); }}
    onFetch={(remote) => {
      modalStore.closeFetch();
      uiStore.operating = 'fetch';
      vscode.postMessage({ type: 'fetch', payload: { remote, prune: true } });
    }}
  />
{/if}

{#if modalStore.pull.show && branchStore.currentBranch?.upstream}
  <PullModal
    upstream={branchStore.currentBranch.upstream}
    currentBranch={branchStore.currentBranchLabel}
    onClose={() => { modalStore.closePull(); }}
    onPull={({ rebase, stash }) => {
      modalStore.closePull();
      uiStore.operating = 'pull';
      vscode.postMessage({ type: 'pull', payload: { rebase, stash } });
    }}
  />
{/if}

{#if modalStore.push.show && branchStore.currentBranch}
  {@const hasUpstream = !!branchStore.currentBranch.upstream && !branchStore.currentBranch.upstreamGone}
  {@const pushBranchName = branchStore.currentBranch.name}
  <PushModal
    branchName={pushBranchName}
    {hasUpstream}
    upstream={branchStore.currentBranch?.upstream ?? ''}
    remotes={branchStore.remotes}
    remoteBranches={branchStore.remoteBranches.map(b => b.name)}
    initialRemote={modalStore.push.remote}
    pushRemote={branchStore.currentBranch.pushRemote}
    commit={modalStore.push.commit}
    onClose={() => { modalStore.closePush(); }}
    onPush={({ forceMode, setUpstream, remote, allTags, toUpstream }) => {
      const force = forceMode === 'none' ? undefined : forceMode;
      // Pushing to the tracked upstream stays a bare `git push` (git resolves
      // the target); any other remote gets an explicit remote + refspec (#68).
      const remoteArg = toUpstream ? undefined : remote;
      const branchArg = toUpstream ? undefined : pushBranchName;
      const commitArg = modalStore.push.commit?.hash;
      modalStore.closePush();
      uiStore.operating = 'push';
      // All tags ride on the push message, so the host pushes them only after the branch went.
      const allTagsTo = allTags ? remote : undefined;
      vscode.postMessage({ type: 'push', payload: commitArg
        // Push up to here: only the remote matters; the backend targets the current branch.
        ? { commit: commitArg, remote: remoteArg, force, allTagsTo }
        : { remote: remoteArg, branch: branchArg, force, setUpstream: !toUpstream && setUpstream, allTagsTo } });
    }}
  />
{/if}

{#if modalStore.manageRemotes.show}
  <ManageRemotesModal
    remotes={branchStore.remotes}
    onClose={() => { modalStore.closeManageRemotes(); }}
    onAdd={(name, url) => { vscode.postMessage({ type: 'addRemote', payload: { name, url } }); }}
    onRemove={(name) => { vscode.postMessage({ type: 'removeRemote', payload: { name } }); }}
    onSetUrl={(name, url) => { vscode.postMessage({ type: 'setRemoteUrl', payload: { name, url } }); }}
    onOpenInBrowser={(name) => { vscode.postMessage({ type: 'openRemoteInBrowser', payload: { remote: name } }); }}
  />
{/if}

{#if modalStore.addRemote.show}
  <AddRemoteModal
    remotes={branchStore.remotes}
    onClose={() => { modalStore.closeAddRemote(); }}
    onAdd={(name, url) => { modalStore.closeAddRemote(); vscode.postMessage({ type: 'addRemote', payload: { name, url } }); }}
  />
{/if}

{#if modalStore.noRemotesError.show}
  <NoRemotesErrorModal
    onClose={() => { modalStore.closeNoRemotesError(); }}
    onAddRemote={() => { modalStore.closeNoRemotesError(); modalStore.openAddRemote(); }}
  />
{/if}
