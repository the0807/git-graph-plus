<script lang="ts">
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import ModalWarning from '../common/ModalWarning.svelte';
  import type { LocalChangesChoice } from '../../../../src/utils/modal-defaults';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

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
  let dirtyOption = $state<LocalChangesChoice>(defaultsStore.current.checkoutRemote.dirty);
  let nameInput: HTMLInputElement | undefined = $state();

  onMount(() => { nameInput?.focus(); });

  function handleSubmit() {
    if (localName.trim()) {
      onCheckout(localName.trim(), dirty ? dirtyOption : 'keep');
    }
  }
</script>

<Modal title={t('checkoutRemote.title')} {onClose}>
  <p class="modal-desc">{t('checkoutRemote.desc', { remote: remoteName })}</p>
  <div class="modal-context-card">
    <span use:tooltip={remoteName} class="modal-pill modal-pill--target"><i class="codicon codicon-cloud"></i><span class="modal-pill-text">{remoteName}</span></span>
  </div>
  <div class="modal-form-group">
    <label class="modal-field-label" for="checkout-local-name">{t('checkoutRemote.localName')}</label>
    <input
      class="modal-input"
      id="checkout-local-name"
      type="text"
      bind:this={nameInput}
      bind:value={localName}
      onkeydown={(e) => { if (isSubmitEnter(e)) handleSubmit(); }}
    />
  </div>
  {#if dirty}
    <div class="modal-form-group">
      <div class="modal-field-label">{t('checkout.localChanges')}</div>
      <label class="modal-radio">
        <input type="radio" name="remote-dirty-option" value="keep" bind:group={dirtyOption} />
        <span>{t('checkout.keepChanges')}</span>
      </label>
      <label class="modal-radio">
        <input type="radio" name="remote-dirty-option" value="stash" bind:group={dirtyOption} />
        <span>{t('checkout.stash')}</span>
      </label>
      <label class="modal-radio">
        <input type="radio" name="remote-dirty-option" value="discard" bind:group={dirtyOption} />
        <span>{t('checkout.discardAll')}</span>
      </label>
    </div>
    {#if dirtyOption === 'discard'}
      <ModalWarning html={tHtml('checkout.discardWarning')} />
    {/if}
  {/if}
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" onclick={handleSubmit} disabled={!localName.trim()}>{t('checkoutRemote.checkout')}</button>
  </div>
</Modal>
