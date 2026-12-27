<script lang="ts">
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import ModalWarning from '../common/ModalWarning.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { newBranchNameError } from '../../lib/utils/new-branch-name';
  import { stashLabel } from '../../../../src/git/ref-names';

  interface Props {
    index: number;
    /** The stash's message, shown as its label (stash@{n} when empty). */
    message: string;
    onClose: () => void;
    onCreate: (name: string) => void;
  }

  let { index, message, onClose, onCreate }: Props = $props();
  const label = $derived(stashLabel({ index, message }));
  let name = $state('');
  let nameInput: HTMLInputElement | undefined = $state();
  const nameError = $derived(newBranchNameError(name));

  onMount(() => { nameInput?.focus(); });

  function handleSubmit() {
    const trimmed = name.trim();
    if (!trimmed || nameError) return;
    onCreate(trimmed);
  }
</script>

<Modal title={t('stashBranch.title')} {onClose}>
  <p class="modal-desc">{t('stashBranch.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={ifCut(label)} class="modal-pill modal-pill--stash"><i class="codicon codicon-archive"></i><span class="modal-pill-text">{label}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={ifCut(name.trim() || '...')} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{name.trim() || '...'}</span></span>
  </div>
  <div class="modal-form-group">
    <label class="modal-field-label" for="stash-branch-name">{t('createBranch.name')}</label>
    <input
      class="modal-input"
      id="stash-branch-name"
      type="text"
      bind:this={nameInput}
      bind:value={name}
      placeholder={t('createBranch.namePlaceholder')}
      onkeydown={(e) => { if (isSubmitEnter(e)) handleSubmit(); }}
    />
  </div>
  <div class="modal-footer">
    {#if nameError}
      <ModalWarning text={nameError} />
    {/if}
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" onclick={handleSubmit} disabled={!name.trim() || !!nameError}>{t('createBranch.createAndCheckout')}</button>
    </div>
  </div>
</Modal>
