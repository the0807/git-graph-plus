<script lang="ts">
  import { commitRow } from '../../lib/utils/commit-list-item';
  // Every modal opened through modalStore, rendered once for the whole
  // webview. App.svelte mounts this; components open modals via modalStore.
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import DeleteBranchModal from './DeleteBranchModal.svelte';
  import DeleteTagModal from './DeleteTagModal.svelte';
  import CreateBranchModal from './CreateBranchModal.svelte';
  import CreateTagModal from './CreateTagModal.svelte';
  import MergeBranchModal from './MergeBranchModal.svelte';
  import CheckoutRemoteModal from './CheckoutRemoteModal.svelte';
  import AddWorktreeModal from './AddWorktreeModal.svelte';
  import StashDropModal from './StashDropModal.svelte';
  import StashBranchModal from './StashBranchModal.svelte';
  import StashApplyModal from './StashApplyModal.svelte';
  import StashRestoreModal from './StashRestoreModal.svelte';
  import StashSaveModal from './StashSaveModal.svelte';
  import AmendModal from './AmendModal.svelte';
  import RenameBranchModal from './RenameBranchModal.svelte';
  import DeleteRemoteBranchModal from './DeleteRemoteBranchModal.svelte';
  import DeleteRemoteTagModal from './DeleteRemoteTagModal.svelte';
  import RemoveWorktreeModal from './RemoveWorktreeModal.svelte';
  import PushTagModal from './PushTagModal.svelte';
  import TagDetailsModal from './TagDetailsModal.svelte';
  import FetchModal from './FetchModal.svelte';
  import PullModal from './PullModal.svelte';
  import PushModal from './PushModal.svelte';
  import ManageRemotesModal from './ManageRemotesModal.svelte';
  import UserDetailsModal from './UserDetailsModal.svelte';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import SetUpstreamModal from './SetUpstreamModal.svelte';
  import FlowInitModal from './FlowInitModal.svelte';
  import FlowStartModal from './FlowStartModal.svelte';
  import FlowFinishModal from './FlowFinishModal.svelte';
  import DirtyActionModal from './DirtyActionModal.svelte';
  import { dragRebaseMessage, dragMergeMessage } from '../../lib/utils/dragDrop';
  import { dirtyPayload } from '../../lib/utils/dirty-payload';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import type { FlowConfig, OperationType, RemoteBranchRef } from '../../lib/types';
  import { isRemoteHead, remoteBranchName } from '../../lib/ref-badge';
  import InteractiveRebase from '../rebase/InteractiveRebase.svelte';
  import RebaseTargetModal from './RebaseTargetModal.svelte';
  import ResetModal from './ResetModal.svelte';
  import RebaseBranchModal from './RebaseBranchModal.svelte';
  import CherryPickModal from './CherryPickModal.svelte';
  import RevertModal from './RevertModal.svelte';
  import AutosquashCommitModal from './AutosquashCommitModal.svelte';
  import SquashModal from './SquashModal.svelte';
  import CheckoutCommitModal from './CheckoutCommitModal.svelte';
  import FastForwardModal from './FastForwardModal.svelte';
  import WorktreeBlockedModal from './WorktreeBlockedModal.svelte';
  import AbortConfirmModal from './AbortConfirmModal.svelte';
  import AddRemoteModal from './AddRemoteModal.svelte';
  import NoRemotesErrorModal from './NoRemotesErrorModal.svelte';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import { checkoutBranch, checkoutRemoteBranch } from '../../lib/checkout-flow';
  import { flowShortName } from '../../../../src/git/flow-name';
  import { headRef, REMOTES_PREFIX } from '../../../../src/git/ref-names';

  interface Props {
    /** git-flow's branch names and prefixes; the flow start/finish modals need it. */
    flowConfig: FlowConfig | null;
    /** Abort the paused operation once confirmed (App tracks it as pending). */
    onAbortOperation?: (operation: OperationType) => void;
  }
  let { flowConfig, onAbortOperation = () => {} }: Props = $props();

  const vscode = getVsCodeApi();

  /** What a new branch starts at: a branch by its full ref, as git refuses a
   *  name a tag has too; a commit or HEAD as it is. */
  const startRef = (name: string) => (branchStore.localBranches.some(b => b.name === name) ? headRef(name) : name);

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

{#if modalStore.deleteBranch.show}
  <DeleteBranchModal
    branchName={modalStore.deleteBranch.name}
    onClose={() => { modalStore.closeDeleteBranch(); }}
    onDelete={(force, deleteWorktreePath, deleteRemote) => { const name = modalStore.deleteBranch.name; modalStore.closeDeleteBranch(); vscode.postMessage({ type: 'deleteBranch', payload: { name, force, worktreePath: deleteWorktreePath, deleteRemote } }); }}
  />
{/if}

{#if modalStore.deleteTag.show}
  <DeleteTagModal
    tagName={modalStore.deleteTag.name}
    hasRemote={branchStore.remotes.length > 0}
    onClose={() => { modalStore.closeDeleteTag(); }}
    onDelete={(deleteRemote) => { const name = modalStore.deleteTag.name; modalStore.closeDeleteTag(); vscode.postMessage({ type: 'deleteTag', payload: { name, deleteRemote } }); }}
  />
{/if}

{#if modalStore.stashDrop.show}
  <StashDropModal
    index={modalStore.stashDrop.index}
    message={modalStore.stashDrop.message}
    onClose={() => { modalStore.closeStashDrop(); }}
    onDrop={() => { const { hash } = modalStore.stashDrop; modalStore.closeStashDrop(); vscode.postMessage({ type: 'stashDrop', payload: { hash } }); }}
  />
{/if}

{#if modalStore.stashBranch.show}
  <StashBranchModal
    index={modalStore.stashBranch.index}
    message={modalStore.stashBranch.message}
    onClose={() => { modalStore.closeStashBranch(); }}
    onCreate={(name) => { const { hash } = modalStore.stashBranch; modalStore.closeStashBranch(); vscode.postMessage({ type: 'stashBranch', payload: { hash, name } }); }}
  />
{/if}

{#if modalStore.stashApply.show}
  <StashApplyModal
    index={modalStore.stashApply.index}
    message={modalStore.stashApply.message}
    drop={modalStore.stashApply.drop}
    targetBranch={branchStore.currentBranchLabel}
    onClose={() => { modalStore.closeStashApply(); }}
    onApply={() => { const { hash, drop } = modalStore.stashApply; modalStore.closeStashApply(); vscode.postMessage({ type: 'stashApply', payload: { hash, drop } }); }}
  />
{/if}

{#if modalStore.stashRestore.show}
  <StashRestoreModal
    index={modalStore.stashRestore.index}
    message={modalStore.stashRestore.message}
    paths={modalStore.stashRestore.paths}
    onClose={() => { modalStore.closeStashRestore(); }}
    onRestore={() => { const { hash, index, paths } = modalStore.stashRestore; const plainPaths = [...paths]; modalStore.closeStashRestore(); vscode.postMessage({ type: 'restoreStashFiles', payload: { hash, index, paths: plainPaths } }); }}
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
    onCreate={(name, startPoint, checkout, publish) => { modalStore.closeCreateBranch(); vscode.postMessage({ type: 'createBranch', payload: { name, startPoint: startRef(startPoint), checkout, publish } }); }}
  />
{/if}

{#if modalStore.createTag.show}
  <CreateTagModal
    startPoint={modalStore.createTag.ref}
    onClose={() => { modalStore.closeCreateTag(); }}
    onCreate={(name, message, startPoint, push) => { modalStore.closeCreateTag(); vscode.postMessage({ type: 'createTag', payload: { name, ref: startPoint, message: message || undefined, push } }); }}
  />
{/if}

{#if modalStore.stashSave.show}
  <StashSaveModal
    onClose={() => { modalStore.closeStashSave(); }}
    onSave={(message, includeUntracked, keepIndex) => { modalStore.closeStashSave(); vscode.postMessage({ type: 'stashSave', payload: { message: message || undefined, includeUntracked, keepIndex } }); }}
  />
{/if}

{#if modalStore.amend.show}
  <AmendModal
    hash={modalStore.amend.hash}
    message={modalStore.amend.message}
    isPushed={modalStore.amend.isPushed}
    onClose={() => { modalStore.closeAmend(); }}
    onAmend={(opts) => { modalStore.closeAmend(); vscode.postMessage({ type: 'amendCommit', payload: opts }); }}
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

{#if modalStore.pushTag.show}
  <PushTagModal
    tagName={modalStore.pushTag.tagName}
    remotes={branchStore.remotes}
    initialRemote={modalStore.pushTag.remote}
    onClose={() => { modalStore.closePushTag(); }}
    onPush={(remote) => {
      const name = modalStore.pushTag.tagName;
      modalStore.closePushTag();
      if (name === null) vscode.postMessage({ type: 'pushAllTags', payload: { remote } });
      else vscode.postMessage({ type: 'pushTag', payload: { name, remote } });
    }}
  />
{/if}

{#if modalStore.tagDetails.show}
  <TagDetailsModal
    name={modalStore.tagDetails.name}
    message={modalStore.tagDetails.message}
    onClose={() => { modalStore.closeTagDetails(); }}
  />
{/if}

{#if modalStore.deleteRemoteTag.show}
  <DeleteRemoteTagModal
    tagName={modalStore.deleteRemoteTag.tagName}
    onClose={() => { modalStore.closeDeleteRemoteTag(); }}
    onDelete={() => { const name = modalStore.deleteRemoteTag.tagName; modalStore.closeDeleteRemoteTag(); vscode.postMessage({ type: 'deleteRemoteTag', payload: { name } }); }}
  />
{/if}

{#if modalStore.addWorktree.show}
  <AddWorktreeModal
    defaultPath={modalStore.addWorktree.defaultPath}
    startPoint={modalStore.addWorktree.startPoint}
    onClose={() => { modalStore.closeAddWorktree(); }}
    onAdd={(path, branch, newBranch) => { modalStore.closeAddWorktree(); vscode.postMessage({ type: 'worktreeAdd', payload: { path, branch: branch && newBranch ? startRef(branch) : branch, newBranch } }); }}
  />
{/if}

{#if modalStore.dragAction}
  <DirtyActionModal
    title={t('dirtyAction.title')}
    confirmLabel={t('dirtyAction.continue')}
    onConfirm={(dirty) => {
      const d = modalStore.dragAction!;
      modalStore.closeDragAction();
      vscode.postMessage(d.op === 'rebase'
        ? dragRebaseMessage(d.source, d.target, dirty)
        : dragMergeMessage(d.source, d.target, dirty));
    }}
    onClose={() => { modalStore.closeDragAction(); }}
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

{#if modalStore.removeWorktree.show}
  <RemoveWorktreeModal
    path={modalStore.removeWorktree.path}
    branch={modalStore.removeWorktree.branch}
    onClose={() => { modalStore.closeRemoveWorktree(); }}
    onRemove={(deleteBranch, forceDeleteBranch) => { const { path, branch } = modalStore.removeWorktree; modalStore.closeRemoveWorktree(); vscode.postMessage({ type: 'worktreeRemove', payload: { path, deleteBranch: deleteBranch ? branch : undefined, forceDeleteBranch } }); }}
  />
{/if}

{#if modalStore.flowInit.show}
  <FlowInitModal
    onClose={() => { modalStore.closeFlowInit(); }}
    onInit={(options) => {
      modalStore.closeFlowInit();
      vscode.postMessage({ type: 'flowInit', payload: options });
    }}
  />
{/if}

{#if modalStore.flowStart.show && flowConfig?.topics[modalStore.flowStart.flowType]}
  {@const flowType = modalStore.flowStart.flowType}
  {@const topic = flowConfig.topics[flowType]!}
  <FlowStartModal
    {flowType}
    prefix={topic.prefix}
    baseBranch={topic.startPoint}
    onClose={() => { modalStore.closeFlowStart(); }}
    onStart={(name) => {
      const ft = flowType;
      modalStore.closeFlowStart();
      vscode.postMessage({ type: 'flowAction', payload: { flowType: ft, action: 'start', name } });
    }}
  />
{/if}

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

{#if modalStore.userDetails.show}
  <UserDetailsModal
    onClose={() => { modalStore.closeUserDetails(); }}
    onSave={(scope, name, email) => { vscode.postMessage({ type: 'setUserDetails', payload: { scope, name, email } }); }}
    onRemove={(scope) => { vscode.postMessage({ type: 'removeUserDetails', payload: { scope } }); }}
  />
{/if}

{#if modalStore.flowFinish.show && flowConfig?.topics[modalStore.flowFinish.flowType]}
  {@const topic = flowConfig.topics[modalStore.flowFinish.flowType]!}
  <FlowFinishModal
    flowType={modalStore.flowFinish.flowType}
    branchName={modalStore.flowFinish.branchName}
    config={flowConfig}
    {topic}
    onClose={() => { modalStore.closeFlowFinish(); }}
    onFinish={() => {
      const ft = modalStore.flowFinish.flowType;
      const bn = modalStore.flowFinish.branchName;
      const name = flowShortName(bn, topic);
      modalStore.closeFlowFinish();
      vscode.postMessage({ type: 'flowAction', payload: { flowType: ft, action: 'finish', name } });
    }}
  />
{/if}

<!-- Commit row modals (opened from the graph's menus and double-clicks) -->

{#if modalStore.interactiveRebase.show}
  {@const base = modalStore.interactiveRebase.base}
  <InteractiveRebase
    {base}
    branchName={branchStore.currentBranch?.name ?? 'HEAD'}
    onClose={() => { modalStore.closeInteractiveRebase(); uiStore.exitMultiSelect(); }}
  />
{/if}

{#if modalStore.rebaseTarget.show}
  <RebaseTargetModal
    branches={modalStore.rebaseTarget.branches}
    currentBranch={branchStore.currentBranch?.name ?? ''}
    onConfirm={(branch, dirty) => {
      // rebaseAfterCheckout stays set: the editor opens once this checkout completes.
      modalStore.closeRebaseTarget();
      vscode.postMessage({ type: 'checkout', payload: { ref: branch, ...dirty } });
    }}
    onClose={() => {
      if (!modalStore.rebaseTarget.show) return;
      modalStore.closeRebaseTarget();
      modalStore.rebaseAfterCheckout = null;
      uiStore.exitMultiSelect();
    }}
  />
{/if}

{#if modalStore.reset.show}
  <ResetModal
    hash={modalStore.reset.hash}
    branchName={branchStore.currentBranch?.name ?? 'HEAD'}
    defaultMode={modalStore.reset.defaultMode}
    onConfirm={(mode) => { vscode.postMessage({ type: 'reset', payload: { ref: modalStore.reset.hash, mode } }); }}
    onClose={() => { modalStore.closeReset(); }}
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

{#if modalStore.cherryPick.show}
  <CherryPickModal
    commits={modalStore.cherryPick.commits.map(commitRow)}
    branch={branchStore.currentBranchLabel}
    onClose={() => { modalStore.closeCherryPick(); }}
    onCherryPick={({ noCommit, pushAfter }) => {
      const commits = [...modalStore.cherryPick.commits];
      modalStore.closeCherryPick();
      if (commits.length > 1) {
        uiStore.exitMultiSelect();
        vscode.postMessage({ type: 'cherryPick', payload: { commit: commits[0], commits, noCommit, pushAfter } });
      } else {
        vscode.postMessage({ type: 'cherryPick', payload: { commit: commits[0], noCommit, pushAfter } });
      }
    }}
  />
{/if}

{#if modalStore.revert.show}
  <RevertModal
    commit={commitRow(modalStore.revert.hash)}
    branch={branchStore.currentBranchLabel}
    onClose={() => { modalStore.closeRevert(); }}
    onRevert={({ noCommit, pushAfter }) => {
      const commit = modalStore.revert.hash;
      modalStore.closeRevert();
      vscode.postMessage({ type: 'revert', payload: { commit, noCommit, pushAfter } });
    }}
  />
{/if}

{#if modalStore.autosquash.show}
  <AutosquashCommitModal
    mode={modalStore.autosquash.mode}
    commit={modalStore.autosquash.hash}
    subject={modalStore.autosquash.subject}
    message={modalStore.autosquash.message}
    onClose={() => { modalStore.closeAutosquash(); }}
    onConfirm={(message) => {
      const { hash: commit, mode } = modalStore.autosquash;
      modalStore.closeAutosquash();
      if (mode === 'amend') {
        vscode.postMessage({ type: 'commitAmendFixup', payload: { commit, message: message ?? '' } });
      } else {
        vscode.postMessage({ type: mode === 'fixup' ? 'commitFixup' : 'commitSquash', payload: { commit } });
      }
    }}
  />
{/if}

{#if modalStore.squash.show}
  <SquashModal
    chain={modalStore.squash.chain}
    base={modalStore.squash.chain[0].parents[0]}
    hasPushedCommits={modalStore.squash.hasPushedCommits}
    onClose={() => { modalStore.closeSquash(); uiStore.exitMultiSelect(); }}
    onSquash={(todos) => {
      const chain = modalStore.squash.chain;
      modalStore.closeSquash();
      uiStore.exitMultiSelect();
      // squashCount lets the host say how many commits were squashed.
      vscode.postMessage({ type: 'interactiveRebase', payload: { base: chain[0].parents[0], todos, squashCount: chain.length } });
    }}
  />
{/if}

{#if modalStore.checkoutCommit.show}
  {@const m = modalStore.checkoutCommit}
  {@const commitForHash = commitStore.getCommit(m.hash)}
  {@const linkedBranches = commitForHash && !m.detached ? commitForHash.refs.filter(r => r.type === 'branch' || (r.type === 'head' && r.name !== 'HEAD')).map(r => r.name) : []}
  {@const linkedRemoteBranches = commitForHash && !m.detached ? commitForHash.refs.filter((r): r is RemoteBranchRef => r.type === 'remote-branch' && !isRemoteHead(r)).map(r => ({ remote: r.remote, name: r.name })) : []}
  <CheckoutCommitModal
    hash={m.hash}
    {linkedBranches}
    {linkedRemoteBranches}
    currentBranch={branchStore.currentBranch?.name}
    preferredBranch={m.preferred}
    onCheckout={(ref, dirty) => {
      const remote = linkedRemoteBranches.find(rb => remoteBranchName(rb) === ref);
      // The commit itself: the modal already asked about local changes.
      if (ref === m.hash) vscode.postMessage({ type: 'checkout', payload: { ref, pullAfter: false, ...dirty } });
      else if (remote && !linkedBranches.includes(ref)) checkoutRemoteBranch(ref, remote.name, dirty);
      else checkoutBranch(ref, false, dirty);
    }}
    onClose={() => { modalStore.closeCheckoutCommit(); }}
  />
{/if}

{#if modalStore.fastForward.show}
  <FastForwardModal
    localBranch={modalStore.fastForward.localBranch}
    remote={modalStore.fastForward.remote}
    isCurrentBranch={modalStore.fastForward.localBranch === branchStore.currentBranch?.name}
    checkout={modalStore.fastForward.checkout}
    onClose={() => { modalStore.closeFastForward(); }}
    onConfirm={(noCheckout) => {
      const { localBranch: local, remote, dirtyPayload } = modalStore.fastForward;
      modalStore.closeFastForward();
      // A no-checkout fast-forward leaves the working tree alone, so the dirty
      // (stash/clean) payload is irrelevant there.
      const dp = noCheckout ? {} : { ...dirtyPayload };
      vscode.postMessage({ type: 'fastForward', payload: { local, remote, noCheckout, ...dp } });
    }}
  />
{/if}

{#if modalStore.worktreeBlocked.show}
  <WorktreeBlockedModal
    branchRef={modalStore.worktreeBlocked.ref}
    displayPath={modalStore.worktreeBlocked.displayPath}
    onClose={() => { modalStore.closeWorktreeBlocked(); }}
    onOpenInNewWindow={() => {
      const path = modalStore.worktreeBlocked.path;
      modalStore.closeWorktreeBlocked();
      vscode.postMessage({ type: 'openWorktreeInNewWindow', payload: { path } });
    }}
  />
{/if}

{#if modalStore.abortConfirm.show}
  {@const { operation } = modalStore.abortConfirm}
  <AbortConfirmModal
    {operation}
    onClose={() => { modalStore.closeAbortConfirm(); }}
    onConfirm={() => { modalStore.closeAbortConfirm(); onAbortOperation(operation); }}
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
