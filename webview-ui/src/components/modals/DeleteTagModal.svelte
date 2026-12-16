<script lang="ts">
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  interface Props {
    tagName: string;
    hasRemote?: boolean;
    onClose: () => void;
    onDelete: (deleteRemote: boolean) => void;
  }

  let { tagName, hasRemote = false, onClose, onDelete }: Props = $props();
  let deleteRemote = $state(defaultsStore.current.deleteTag.deleteRemote);
  let deleteBtn: HTMLButtonElement | undefined = $state();

  onMount(() => { deleteBtn?.focus(); });
</script>

<Modal title={t('deleteTag.title')} {onClose}>
  <p class="modal-desc">{t('deleteTag.confirm')}</p>
  <div class="modal-context-card">
    <span use:tooltip={tagName} class="modal-pill modal-pill--danger"><i class="codicon codicon-tag"></i><span class="modal-pill-text">{tagName}</span></span>
  </div>
  {#if hasRemote}
    <div class="modal-form-group">
      <label class="modal-checkbox modal-checkbox--danger">
        <input type="checkbox" bind:checked={deleteRemote} />
        <span>{t('deleteTag.deleteRemote')}</span>
      </label>
    </div>
  {/if}
  {#if hasRemote && deleteRemote}
    <p class="modal-warning" role="alert"><i class="codicon codicon-warning"></i><span>{@html tHtml('deleteTag.deleteRemoteWarning')}</span></p>
  {/if}
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="danger-btn" bind:this={deleteBtn} onclick={() => onDelete(hasRemote && deleteRemote)}>{t('sidebar.delete')}</button>
  </div>
</Modal>
