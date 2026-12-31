<script lang="ts">
  import { checkoutProgress } from '../../../lib/stores/checkout-progress.svelte';
  import { headRef, REMOTES_PREFIX } from '../../../../../src/git/ref-names';
  import { t } from '../../../lib/i18n/index.svelte';
  import { branchInWorktree } from '../../../lib/branch-in-worktree';
  import { startRef } from '../../../lib/start-ref';
  import { branchStore } from '../../../lib/stores/branches.svelte';
  import { modalStore } from '../../../lib/stores/modals.svelte';
  import { dirtyPayload } from '../../../lib/utils/dirty-payload';
  import { dragMessage } from '../../../lib/utils/dragDrop';
  import { getVsCodeApi } from '../../../lib/vscode-api';
  import CheckoutRemoteModal from '../CheckoutRemoteModal.svelte';
  import CleanUpBranchesModal from '../CleanUpBranchesModal.svelte';
  import CreateBranchModal from '../CreateBranchModal.svelte';
  import DeleteBranchModal from '../DeleteBranchModal.svelte';
  import DeleteRemoteBranchModal from '../DeleteRemoteBranchModal.svelte';
  import DirtyActionModal from '../DirtyActionModal.svelte';
  import FastForwardModal from '../FastForwardModal.svelte';
  import MergeBranchModal from '../MergeBranchModal.svelte';
  import RebaseBranchModal from '../RebaseBranchModal.svelte';
  import RenameBranchModal from '../RenameBranchModal.svelte';
  import SetUpstreamModal from '../SetUpstreamModal.svelte';

  // Branches: create, rename, delete, check out, merge, rebase, fast-forward, upstream.

  const vscode = getVsCodeApi();
</script>

{#if modalStore.deleteBranch.show}
  <DeleteBranchModal
    branchName={modalStore.deleteBranch.name}
    onClose={() => { modalStore.closeDeleteBranch(); }}
    onDelete={(force, deleteWorktreePath, deleteRemote) => { const name = modalStore.deleteBranch.name; modalStore.closeDeleteBranch(); vscode.postMessage({ type: 'deleteBranch', payload: { name, force, worktreePath: deleteWorktreePath, deleteRemote } }); }}
  />
{/if}

{#if modalStore.cleanUpBranches.show}
  <CleanUpBranchesModal
    onClose={() => { modalStore.closeCleanUpBranches(); }}
    onDelete={(branches) => { modalStore.closeCleanUpBranches(); vscode.postMessage({ type: 'deleteBranches', payload: { branches } }); }}
  />
{/if}

{#if modalStore.renameBranch.show}
  <RenameBranchModal
    oldName={modalStore.renameBranch.oldName}
    onClose={() => { modalStore.closeRenameBranch(); }}
    onRename={(newName) => { const oldName = modalStore.renameBranch.oldName; modalStore.closeRenameBranch(); vscode.postMessage({ type: 'renameBranch', payload: { oldName, newName } }); }}
  />
{/if}

{#if modalStore.merge.show}
  <MergeBranchModal
    source={modalStore.merge.source}
    target={modalStore.merge.target}
    canDeleteSource={branchStore.localBranches.some(b => !b.current && headRef(b.name) === modalStore.merge.source)}
    onClose={() => { modalStore.closeMerge(); }}
    onMerge={(options) => { const branch = modalStore.merge.source; modalStore.closeMerge(); vscode.postMessage({ type: 'merge', payload: { branch, ...options } }); }}
  />
{/if}

{#if modalStore.createBranch.show}
  <CreateBranchModal
    startPoint={modalStore.createBranch.startPoint}
    onClose={() => { modalStore.closeCreateBranch(); }}
    onCreate={(name, startPoint, checkout, publish, publishRemote) => { modalStore.closeCreateBranch(); vscode.postMessage({ type: 'createBranch', payload: { name, startPoint: startRef(startPoint), checkout, publish, publishRemote } }); }}
  />
{/if}

{#if modalStore.checkoutRemote.show}
  <CheckoutRemoteModal
    remoteName={modalStore.checkoutRemote.remoteName}
    defaultLocalName={modalStore.checkoutRemote.localName}
    dirty={modalStore.checkoutRemote.dirty}
    onClose={() => { modalStore.closeCheckoutRemote(); }}
    onCheckout={(localName, dirtyOption) => {
      const remote = modalStore.checkoutRemote.remoteName;
      const existingPayload = modalStore.checkoutRemote.dirtyPayload;
      const wasDirty = modalStore.checkoutRemote.dirty;
      modalStore.closeCheckoutRemote();
      const dp = Object.keys(existingPayload).length > 0 ? existingPayload : dirtyPayload(dirtyOption, wasDirty);
      vscode.postMessage({ type: 'createBranch', payload: { name: localName, startPoint: REMOTES_PREFIX + remote, checkout: true, ...dp } });
    }}
  />
{/if}

{#if modalStore.setUpstream.show}
  <SetUpstreamModal
    branchName={modalStore.setUpstream.branchName}
    currentUpstream={modalStore.setUpstream.currentUpstream}
    onClose={() => { modalStore.closeSetUpstream(); }}
    onSet={(remote, remoteBranch, createRemote) => { const branch = modalStore.setUpstream.branchName; modalStore.closeSetUpstream(); vscode.postMessage({ type: 'setUpstream', payload: { branch, remote, remoteBranch, createRemote } }); }}
  />
{/if}

{#if modalStore.deleteRemoteBranch.show}
  <DeleteRemoteBranchModal
    remote={modalStore.deleteRemoteBranch.remote}
    branchName={modalStore.deleteRemoteBranch.name}
    onClose={() => { modalStore.closeDeleteRemoteBranch(); }}
    onDelete={() => { const { remote, name } = modalStore.deleteRemoteBranch; modalStore.closeDeleteRemoteBranch(); vscode.postMessage({ type: 'deleteRemoteBranch', payload: { remote, name } }); }}
  />
{/if}

{#if modalStore.dragAction}
  <DirtyActionModal
    title={t('dirtyAction.title')}
    confirmLabel={t('dirtyAction.continue')}
    onConfirm={(dirty) => {
      const d = modalStore.dragAction!;
      modalStore.closeDragAction();
      vscode.postMessage(dragMessage(d, dirty));
    }}
    onClose={() => { modalStore.closeDragAction(); }}
  />
{/if}

{#if modalStore.rebase.show}
  <RebaseBranchModal
    branch={branchStore.currentBranchLabel}
    onto={modalStore.rebase.onto}
    onClose={() => { modalStore.closeRebase(); }}
    onRebase={(options) => {
      const onto = modalStore.rebase.onto;
      modalStore.closeRebase();
      vscode.postMessage({ type: 'rebase', payload: { onto, autostash: options.autostash, pushAfter: options.pushAfter } });
    }}
  />
{/if}

{#if modalStore.fastForward.show}
  <FastForwardModal
    localBranch={modalStore.fastForward.localBranch}
    remote={modalStore.fastForward.remote}
    isCurrentBranch={modalStore.fastForward.localBranch === branchStore.currentBranch?.name}
    checkout={modalStore.fastForward.checkout}
    worktree={branchInWorktree(modalStore.fastForward.localBranch)}
    onClose={() => { modalStore.closeFastForward(); }}
    onConfirm={(noCheckout) => {
      const { localBranch: local, remote, dirtyPayload } = modalStore.fastForward;
      modalStore.closeFastForward();
      // A no-checkout fast-forward leaves the working tree alone, so the dirty
      // (stash/clean) payload is irrelevant there.
      const dp = noCheckout ? {} : { ...dirtyPayload };
      if (!noCheckout) checkoutProgress.start(local, 'fastForward');
      vscode.postMessage({ type: 'fastForward', payload: { local, remote, noCheckout, ...dp } });
    }}
  />
{/if}
