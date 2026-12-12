<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';

  interface Props {
    message: string;
    onClose: () => void;
    onDrop: () => void;
  }

  let { message, onClose, onDrop }: Props = $props();
</script>

<Modal title={t('stashDrop.title')} {onClose}>
  <p class="modal-desc">{t('stashDrop.confirm')}</p>
  <div class="modal-context-card">
    <span use:tooltip={message} class="modal-pill modal-pill--danger"><i class="codicon codicon-archive"></i><span class="modal-pill-text">{message}</span></span>
  </div>
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="danger-btn" onclick={onDrop}>{t('sidebar.drop')}</button>
  </div>
</Modal>
