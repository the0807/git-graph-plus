<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { conflictOpLabel } from '../../lib/conflict-op-label';
  import type { OperationType } from '../../lib/types';

  interface Props {
    operation: OperationType;
    onClose: () => void;
    onConfirm: () => void;
  }

  let { operation, onClose, onConfirm }: Props = $props();
</script>

<Modal title={t('conflict.abortTitle')} {onClose}>
  <p class="modal-desc">{@html tHtml('conflict.abortConfirm', { operation: conflictOpLabel(operation) })}</p>
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="danger-btn" onclick={onConfirm}>{t('conflict.abort')}</button>
  </div>
</Modal>
