<script lang="ts">
  import { onMount } from 'svelte';
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  interface Props {
    onClose: () => void;
    onSave: (message: string, includeUntracked: boolean, keepIndex: boolean) => void;
  }

  let { onClose, onSave }: Props = $props();
  let message = $state('');
  let includeUntracked = $state(defaultsStore.current.stashSave.includeUntracked);
  let keepIndex = $state(defaultsStore.current.stashSave.keepIndex);

  let input: HTMLInputElement | undefined = $state();
  onMount(() => { input?.focus(); });

  function submit() {
    // A message of only spaces is no message: git then names the stash itself.
    onSave(message.trim(), includeUntracked, keepIndex);
  }
</script>

<Modal title={t('stashSave.title')} {onClose}>
  <div class="modal-form-group">
    <label class="modal-field-label" for="stash-save-input">{t('stashSave.message')}</label>
    <input id="stash-save-input" class="modal-input" type="text" bind:this={input} bind:value={message} placeholder={t('stashSave.placeholder')}
      onkeydown={(e) => { if (isSubmitEnter(e)) submit(); }} />
  </div>
  <div class="modal-form-group">
    <label class="modal-checkbox">
      <input type="checkbox" bind:checked={includeUntracked} />
      <span>{t('stash.includeUntracked')}</span>
      <span class="modal-flag-badge">--include-untracked</span>
    </label>
  </div>
  <div class="modal-form-group">
    <label class="modal-checkbox">
      <input type="checkbox" bind:checked={keepIndex} />
      <span>{t('stash.keepIndex')}</span>
      <span class="modal-flag-badge">--keep-index</span>
    </label>
  </div>
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" onclick={submit}>{t('stash.stash')}</button>
  </div>
</Modal>
