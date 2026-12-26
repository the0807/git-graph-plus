<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import Modal from '../common/Modal.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  interface Props {
    path: string;
    branch: string;
    onClose: () => void;
    onRemove: (deleteBranch: boolean, forceDeleteBranch: boolean) => void;
  }

  let { path, branch, onClose, onRemove }: Props = $props();
  let deleteBranch = $state(defaultsStore.current.removeWorktree.deleteBranch);
  let force = $state(defaultsStore.current.removeWorktree.forceDeleteBranch);
  const removesBranch = $derived(!!branch && deleteBranch);
</script>

<Modal title={t('worktree.removeTitle')} {onClose}>
  <p class="modal-desc">{t('worktree.removeConfirm')}</p>
  <div class="modal-context-card">
    <span use:tooltip={path} class="modal-pill modal-pill--danger"><i class="codicon codicon-worktree"></i><span class="modal-pill-text">{path}</span></span>
  </div>
  {#if branch}
    <div class="modal-form-group">
      <label class="modal-checkbox modal-checkbox--danger">
        <input type="checkbox" bind:checked={deleteBranch} />
        <span>{t('worktree.deleteBranch', { name: branch })}</span>
      </label>
      {#if deleteBranch}
        <!-- Like the Delete Branch modal: -d keeps an unmerged branch unless forced. -->
        <label class="modal-checkbox modal-checkbox--danger">
          <input type="checkbox" bind:checked={force} />
          <span>{t('deleteBranch.force')}</span>
          <span class="modal-flag-badge">-D</span>
        </label>
      {/if}
    </div>
  {/if}
  <div class="modal-footer">
    {#if removesBranch}
      <ModalWarning html={tHtml('removeWorktree.deleteBranchWarning')} />
    {/if}
    {#if removesBranch && force}
      <ModalWarning html={tHtml('deleteBranch.forceWarning')} />
    {/if}
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="danger-btn" onclick={() => onRemove(removesBranch, removesBranch && force)}>{t('sidebar.delete')}</button>
    </div>
  </div>
</Modal>
