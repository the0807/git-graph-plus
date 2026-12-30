<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { stashLabel } from '../../../../src/git/ref-names';

  interface Props {
    index: number;
    message: string;
    onClose: () => void;
    onDrop: () => void;
  }

  let { index, message, onClose, onDrop }: Props = $props();
  // An empty message shows as stash@{n}, as in the Apply and Restore modals.
  const label = $derived(stashLabel({ index, message }));
</script>

<Modal title={t('stashDrop.title')} {onClose}>
  <p class="modal-desc">{@html tHtml('stashDrop.confirm')}</p>
  <div class="modal-context-card">
    <span use:tooltip={ifCut(label)} class="modal-pill modal-pill--danger"><i class="codicon codicon-archive"></i><span class="modal-pill-text">{label}</span></span>
  </div>
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="danger-btn" onclick={onDrop}>{t('sidebar.drop')}</button>
  </div>
</Modal>
