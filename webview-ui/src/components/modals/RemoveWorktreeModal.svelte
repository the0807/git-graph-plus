<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  interface Props {
    path: string;
    branch: string;
    onClose: () => void;
    onRemove: (deleteBranch: boolean) => void;
  }

  let { path, branch, onClose, onRemove }: Props = $props();
  let deleteBranch = $state(defaultsStore.current.removeWorktree.deleteBranch);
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
    </div>
  {/if}
  {#if branch && deleteBranch}
    <p class="modal-warning" role="alert"><i class="codicon codicon-warning"></i><span>{@html t('removeWorktree.deleteBranchWarning')}</span></p>
  {/if}
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="danger-btn" onclick={() => onRemove(!!branch && deleteBranch)}>{t('sidebar.delete')}</button>
  </div>
</Modal>
