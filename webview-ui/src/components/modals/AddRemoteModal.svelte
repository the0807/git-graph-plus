<script lang="ts">
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { newRemoteNameError } from '../../lib/utils/new-remote-name';
  import ModalWarning from '../common/ModalWarning.svelte';

  interface Props {
    /** The remotes there are, so a taken name is caught before git refuses it. */
    remotes: readonly { name: string }[];
    onClose: () => void;
    onAdd: (name: string, url: string) => void;
  }

  let { remotes, onClose, onAdd }: Props = $props();
  let name = $state('');
  let url = $state('');
  let nameInput: HTMLInputElement | undefined = $state();

  const nameError = $derived(newRemoteNameError(name, remotes));
  const canAdd = $derived(!!name.trim() && !!url.trim() && !nameError);

  onMount(() => { nameInput?.focus(); });

  function handleSubmit() {
    if (canAdd) onAdd(name.trim(), url.trim());
  }
</script>

<Modal title={t('addRemote.title')} {onClose}>
  <div class="modal-form-group">
    <label class="modal-field-label" for="add-remote-name">{t('addRemote.name')}</label>
    <input
      class="modal-input"
      id="add-remote-name"
      type="text"
      bind:this={nameInput}
      bind:value={name}
      placeholder="upstream"
      onkeydown={(e) => { if (isSubmitEnter(e)) handleSubmit(); }}
    />
  </div>
  <div class="modal-form-group">
    <label class="modal-field-label" for="add-remote-url">{t('addRemote.url')}</label>
    <input
      class="modal-input"
      id="add-remote-url"
      type="text"
      bind:value={url}
      placeholder="https://github.com/..."
      onkeydown={(e) => { if (isSubmitEnter(e)) handleSubmit(); }}
    />
  </div>
  <div class="modal-footer">
    {#if nameError}
      <ModalWarning text={nameError} />
    {/if}
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" onclick={handleSubmit} disabled={!canAdd}>{t('addRemote.add')}</button>
    </div>
  </div>
</Modal>
