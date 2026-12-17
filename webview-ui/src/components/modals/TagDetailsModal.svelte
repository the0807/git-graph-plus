<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';

  interface Props {
    name: string;
    message?: string;
    onClose: () => void;
  }

  let { name, message, onClose }: Props = $props();
</script>

<Modal title={t('graph.showTagDetails', { tag: name })} {onClose}>
  <div class="modal-context-card">
    <span use:tooltip={name} class="modal-pill modal-pill--tag"><i class="codicon codicon-tag"></i><span class="modal-pill-text">{name}</span></span>
  </div>
  {#if message}
    <div class="modal-form-group">
      <label class="modal-field-label" for="tag-details-message">{t('createTag.message')}</label>
      <textarea id="tag-details-message" class="modal-input tag-details-message" readonly rows="6">{message}</textarea>
    </div>
  {/if}
  <div class="form-actions">
    <button onclick={onClose}>{t('common.close')}</button>
  </div>
</Modal>

<style>
  /* Read-only: styled like the read-only message box in AmendModal. */
  .tag-details-message {
    resize: vertical;
    font-family: var(--vscode-editor-font-family, monospace);
    cursor: default;
    opacity: 0.85;
  }
</style>
