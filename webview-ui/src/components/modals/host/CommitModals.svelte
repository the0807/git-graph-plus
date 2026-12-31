<script lang="ts">
  import { checkoutBranch, checkoutRemoteBranch, postCheckout, postFastForward } from '../../../lib/checkout-flow';
  import { isRemoteHead, remoteBranchName } from '../../../lib/ref-badge';
  import { branchStore } from '../../../lib/stores/branches.svelte';
  import { commitStore } from '../../../lib/stores/commits.svelte';
  import { modalStore } from '../../../lib/stores/modals.svelte';
  import { uiStore } from '../../../lib/stores/ui.svelte';
  import type { RemoteBranchRef } from '../../../lib/types';
  import { commitRow } from '../../../lib/utils/commit-list-item';
  import { getVsCodeApi } from '../../../lib/vscode-api';
  import InteractiveRebase from '../../rebase/InteractiveRebase.svelte';
  import AmendModal from '../AmendModal.svelte';
  import AutosquashCommitModal from '../AutosquashCommitModal.svelte';
  import CheckoutCommitModal from '../CheckoutCommitModal.svelte';
  import CherryPickModal from '../CherryPickModal.svelte';
  import RebaseTargetModal from '../RebaseTargetModal.svelte';
  import ResetModal from '../ResetModal.svelte';
  import RevertModal from '../RevertModal.svelte';
  import SquashModal from '../SquashModal.svelte';
  import UndoModal from '../UndoModal.svelte';

  // Commits: amend, check out, reset, cherry-pick, revert, squash, interactive rebase.

  const vscode = getVsCodeApi();
</script>

{#if modalStore.amend.show}
  <AmendModal
    hash={modalStore.amend.hash}
    message={modalStore.amend.message}
    isPushed={modalStore.amend.isPushed}
    onClose={() => { modalStore.closeAmend(); }}
    onAmend={(opts) => { modalStore.closeAmend(); vscode.postMessage({ type: 'amendCommit', payload: opts }); }}
  />
{/if}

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
      postCheckout({ ref: branch, ...dirty });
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

{#if modalStore.undo.show}
  <UndoModal
    onClose={() => { modalStore.closeUndo(); }}
    onUndo={(plan) => { modalStore.closeUndo(); vscode.postMessage({ type: 'undo', payload: { plan } }); }}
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
    onSquash={(todos, options) => {
      const chain = modalStore.squash.chain;
      modalStore.closeSquash();
      uiStore.exitMultiSelect();
      // squashCount lets the host say how many commits were squashed.
      vscode.postMessage({ type: 'interactiveRebase', payload: { base: chain[0].parents[0], todos, squashCount: chain.length, ...options } });
    }}
  />
{/if}

{#if modalStore.checkoutCommit.show}
  {@const m = modalStore.checkoutCommit}
  {@const commitForHash = commitStore.getCommit(m.hash)}
  <!-- Not those of other worktrees, which can't be checked out here. -->
  {@const linkedBranches = m.tracking ? m.tracking.branches : commitForHash && !m.detached ? commitForHash.refs.filter(r => (r.type === 'branch' && !branchStore.otherWorktreeOf(r.name)) || (r.type === 'head' && r.name !== 'HEAD')).map(r => r.name) : []}
  {@const linkedRemoteBranches = commitForHash && !m.detached ? commitForHash.refs.filter((r): r is RemoteBranchRef => r.type === 'remote-branch' && !isRemoteHead(r)).map(r => ({ remote: r.remote, name: r.name })) : []}
  <!-- Anew when it opens again right after it closed. -->
  {#key m}
    <CheckoutCommitModal
      hash={m.hash}
      {linkedBranches}
      {linkedRemoteBranches}
      currentBranch={branchStore.currentBranch?.name}
      preferredBranch={m.preferred}
      trackedRemote={m.tracking?.remote}
      changesSettled={!!m.tracking?.dirtyPayload.localChanges}
      onCheckout={(ref, choice, behind) => {
        const { hash, tracking } = modalStore.checkoutCommit;
        const dirty = tracking?.dirtyPayload.localChanges ? tracking.dirtyPayload : choice;
        const remote = linkedBranches.includes(ref) ? undefined : linkedRemoteBranches.find(rb => remoteBranchName(rb) === ref);
        // Before going on: a remote branch may open this modal again, for its local ones.
        modalStore.closeCheckoutCommit();
        // The commit itself: the modal already asked about local changes.
        if (ref === hash) postCheckout({ ref, pullAfter: false, ...dirty });
        else if (remote) checkoutRemoteBranch(ref, remote.name, dirty);
        else {
          const upstream = branchStore.localBranches.find(b => b.name === ref)?.upstream;
          if (upstream && (behind === 'fast-forward' || behind === 'in-place')) postFastForward(ref, upstream, behind === 'in-place', dirty);
          else checkoutBranch(ref, false, dirty, behind === 'checkout');
        }
      }}
      onClose={() => { modalStore.closeCheckoutCommit(); }}
    />
  {/key}
{/if}
