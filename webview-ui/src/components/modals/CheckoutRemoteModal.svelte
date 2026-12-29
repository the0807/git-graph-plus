<script lang="ts">
  import DirtyChoice from '../common/DirtyChoice.svelte';
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import type { LocalChangesChoice } from '../../../../src/utils/modal-defaults';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { remoteBranchLabel, remoteBranchTip } from '../../lib/remote-address';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';
  import { newBranchNameError } from '../../lib/utils/new-branch-name';
  import ModalWarning from '../common/ModalWarning.svelte';

  interface Props {
    remoteName: string;
    defaultLocalName: string;
    dirty: boolean;
    onClose: () => void;
    onCheckout: (localName: string, dirtyOption: LocalChangesChoice) => void;
  }

  let { remoteName, defaultLocalName, dirty, onClose, onCheckout }: Props = $props();
  // svelte-ignore state_referenced_locally
  let localName = $state(defaultLocalName);
  let dirtyOption = $state<LocalChangesChoice>(defaultsStore.current.checkout.dirty);
  let nameInput: HTMLInputElement | undefined = $state();

  onMount(() => { nameInput?.focus(); });

  const nameError = $derived(newBranchNameError(localName));

  function handleSubmit() {
    if (localName.trim() && !nameError) {
      onCheckout(localName.trim(), dirty ? dirtyOption : 'keep');
    }
  }
</script>

<Modal title={t('checkoutRemote.title')} {onClose}>
  <p class="modal-desc">{t('checkoutRemote.desc', { remote: remoteName })}</p>
  <div class="modal-context-card">
    <span use:tooltip={remoteBranchTip(remoteName)} class="modal-pill modal-pill--target"><i class="codicon codicon-cloud"></i><span class="modal-pill-text">{remoteBranchLabel(remoteName)}</span></span>
  </div>
  <div class="modal-form-group">
    <label class="modal-field-label" for="checkout-local-name">{t('checkoutRemote.localName')}</label>
    <input
      class="modal-input"
      id="checkout-local-name"
      type="text"
      bind:this={nameInput}
      bind:value={localName}
      onkeydown={(e) => { if (isSubmitEnter(e) && !(dirty && dirtyOption === 'discard')) handleSubmit(); }}
    />
  </div>
  {#if nameError}
    <ModalWarning text={nameError} />
  {/if}
  {#if dirty}
    <DirtyChoice value={dirtyOption} onChange={(v) => { dirtyOption = v; }} name="remote-dirty-option" allowKeep />
  {/if}
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <!-- Discarding can't be undone: a danger button, which Enter doesn't press. -->
    <button class={dirty && dirtyOption === 'discard' ? 'danger-btn' : 'primary'} onclick={handleSubmit} disabled={!localName.trim() || !!nameError}>{t('checkoutRemote.checkout')}</button>
  </div>
</Modal>
