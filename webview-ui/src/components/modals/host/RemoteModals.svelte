<script lang="ts">
  import { headRef } from '../../../../../src/git/ref-names';
  import { fetchWithTags } from '../../../lib/fetch-flow';
  import { branchInWorktree } from '../../../lib/branch-in-worktree';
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

  /** The branch the Push modal is for. */
  const pushedBranch = $derived(modalStore.push.branch
    ? branchStore.localBranches.find(b => b.name === modalStore.push.branch)
    : branchStore.currentBranch);

  // Push is opened only on a branch (openPushFlow). A checkout to a detached
  // HEAD, or its deletion, while it is open leaves none to push: close it.
  $effect(() => {
    if (modalStore.push.show && !pushedBranch) modalStore.closePush();
  });
  // Pull likewise needs a branch with an upstream (openPullFlow), and one that
  // isn't the current one a worktree that has it.
  const pulled = $derived.by(() => {
    const { worktreeBranch } = modalStore.pull;
    if (!worktreeBranch) {
      const upstream = branchStore.currentBranch?.upstream;
      return upstream ? { upstream, branch: branchStore.currentBranchLabel, worktree: undefined } : null;
    }
    const worktree = branchInWorktree(worktreeBranch);
    const upstream = branchStore.localBranches.find(b => b.name === worktreeBranch)?.upstream;
    return worktree && upstream ? { upstream, branch: worktreeBranch, worktree } : null;
  });
  $effect(() => {
    if (modalStore.pull.show && !pulled) modalStore.closePull();
  });
</script>

{#if modalStore.fetch.show}
  <FetchModal
    remotes={branchStore.remotes}
    initialRemote={modalStore.fetch.remote}
    initialClashes={modalStore.fetch.clashes}
    onClose={() => { modalStore.closeFetch(); }}
    onFetch={(remote, clashes, replaceTags) => {
      modalStore.closeFetch();
      fetchWithTags(remote, clashes, replaceTags);
    }}
  />
{/if}

{#if modalStore.pull.show && pulled}
  <PullModal
    {...pulled}
    onClose={() => { modalStore.closePull(); }}
    onPull={({ rebase, stash }) => {
      const { worktreeBranch } = modalStore.pull;
      modalStore.closePull();
      uiStore.operating = 'pull';
      vscode.postMessage({ type: 'pull', payload: worktreeBranch ? { worktreeBranch } : { rebase, stash } });
    }}
  />
{/if}

{#if modalStore.push.show && pushedBranch}
  {@const { name, upstream, upstreamIsLocal, upstreamGone, pushRemote, pushTarget, current } = pushedBranch}
  <PushModal
    branchName={name}
    source={current ? 'HEAD' : headRef(name)}
    hasUpstream={!!upstream && !upstreamGone}
    upstream={upstream ?? ''}
    {upstreamIsLocal}
    remotes={branchStore.remotes}
    remoteBranches={branchStore.remoteBranches.map(b => b.name)}
    initialRemote={modalStore.push.remote}
    {pushRemote}
    gitPushTarget={pushTarget}
    commit={modalStore.push.commit}
    onClose={() => { modalStore.closePush(); }}
    onPush={({ forceMode, setUpstream, remote, allTags, toUpstream }) => {
      // Read before the modal closes, which turns `name` into the current branch.
      const payload = {
        commit: modalStore.push.commit?.hash,
        // Without a remote, git's config says where it goes: the tracked
        // upstream. Any other remote is named, with the branch (#68).
        remote: toUpstream ? undefined : remote,
        branch: toUpstream && current ? undefined : name,
        force: forceMode === 'none' ? undefined : forceMode,
        setUpstream,
        // They ride on the push message, so the host pushes them only after the branch went.
        allTagsTo: allTags ? remote : undefined,
      };
      modalStore.closePush();
      uiStore.operating = 'push';
      vscode.postMessage({ type: 'push', payload });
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
