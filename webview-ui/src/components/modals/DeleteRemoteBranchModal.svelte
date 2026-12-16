<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';

  interface Props {
    remote: string;
    branchName: string;
    onClose: () => void;
    onDelete: () => void;
  }

  let { remote, branchName, onClose, onDelete }: Props = $props();
</script>

<Modal title={t('deleteRemoteBranch.title')} {onClose}>
  <p class="modal-desc">{@html tHtml('deleteRemoteBranch.confirm')}</p>
  <div class="modal-context-card">
    <span use:tooltip={`${remote}/${branchName}`} class="modal-pill modal-pill--danger"><i class="codicon codicon-cloud"></i><span class="modal-pill-text">{`${remote}/${branchName}`}</span></span>
  </div>
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="danger-btn" onclick={onDelete}>{t('sidebar.delete')}</button>
  </div>
</Modal>
