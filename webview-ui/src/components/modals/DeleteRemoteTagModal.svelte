<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';

  interface Props {
    tagName: string;
    onClose: () => void;
    onDelete: () => void;
  }

  let { tagName, onClose, onDelete }: Props = $props();
</script>

<Modal title={t('deleteRemoteTag.title')} {onClose}>
  <p class="modal-desc">{@html tHtml('deleteRemoteTag.confirm')}</p>
  <div class="modal-context-card">
    <span use:tooltip={tagName} class="modal-pill modal-pill--danger"><i class="codicon codicon-tag"></i><span class="modal-pill-text">{tagName}</span></span>
  </div>
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="danger-btn" onclick={onDelete}>{t('sidebar.delete')}</button>
  </div>
</Modal>
