<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import Modal from '../common/Modal.svelte';
  import CommitRangeList from '../common/CommitRangeList.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';
  import { deleteRemoteBranchTarget } from '../../../../src/git/upstream-ref';
  import { headRef, remoteBranchRef } from '../../../../src/git/ref-names';

  interface Props {
    branchName: string;
    onClose: () => void;
    onDelete: (force: boolean, deleteWorktree?: string, deleteRemote?: boolean) => void;
  }

  let { branchName, onClose, onDelete }: Props = $props();
  let force = $state(defaultsStore.current.deleteBranch.force);
  let deleteRemote = $state(defaultsStore.current.deleteBranch.deleteRemote);

  const linkedWorktree = $derived(branchStore.worktrees.find(w => !w.isMain && w.branch === branchName));
  // The same lookup the host deletes with, so the option is offered exactly
  // when there is a remote branch it will remove.
  const remoteTarget = $derived(deleteRemoteBranchTarget(branchName, branchStore.branches, branchStore.remotes.map(r => r.name)));
  const deletedRefs = $derived([
    headRef(branchName),
    ...(remoteTarget && deleteRemote ? [remoteBranchRef(remoteTarget.remote, remoteTarget.branch)] : []),
  ]);
  /** Whether there are commits to lose: a list takes the wide size. */
  let listed = $state(false);
</script>

<Modal title={t('deleteBranch.title')} {onClose} wide={listed}>
  <p class="modal-desc">{t('deleteBranch.confirm')}</p>
  <div class="modal-context-card">
    <span use:tooltip={ifCut(branchName)} class="modal-pill modal-pill--danger"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branchName}</span></span>
  </div>
  <CommitRangeList range={{ kind: 'onlyOn', refs: deletedRefs }} label={t('deleteBranch.onlyHere')} onLoad={commits => { listed = !!commits?.length; }} />
  <div class="modal-form-group">
    <label class="modal-checkbox modal-checkbox--danger">
      <input type="checkbox" bind:checked={force} />
      <span>{t('deleteBranch.force')}</span>
      <span class="modal-flag-badge">-D</span>
    </label>
    {#if remoteTarget}
      <label class="modal-checkbox modal-checkbox--danger">
        <input type="checkbox" bind:checked={deleteRemote} />
        <span>{t('deleteBranch.deleteRemote', { target: `${remoteTarget.remote}/${remoteTarget.branch}` })}</span>
      </label>
    {/if}
  </div>
  <div class="modal-footer">
    {#if force}
      <ModalWarning html={tHtml('deleteBranch.forceWarning')} />
    {/if}
    {#if remoteTarget && deleteRemote}
      <ModalWarning html={tHtml('deleteBranch.deleteRemoteWarning')} />
    {/if}
    {#if linkedWorktree}
      <ModalWarning html={tHtml('deleteBranch.worktreeWarning', { name: linkedWorktree.branch || branchName })} />
    {/if}
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="danger-btn" onclick={() => onDelete(force, linkedWorktree?.path, !!remoteTarget && deleteRemote)}>{t('sidebar.delete')}</button>
    </div>
  </div>
</Modal>
