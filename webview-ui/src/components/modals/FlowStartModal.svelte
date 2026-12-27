<script lang="ts">
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import { flowStartDesc, flowStartTitle } from '../../lib/flow-text';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { newBranchNameError } from '../../lib/utils/new-branch-name';
  import ModalWarning from '../common/ModalWarning.svelte';

  interface Props {
    flowType: string;
    prefix: string;
    baseBranch: string;
    onClose: () => void;
    onStart: (name: string) => void;
  }

  let { flowType, prefix, baseBranch, onClose, onStart }: Props = $props();
  let name = $state('');
  let nameInput: HTMLInputElement | undefined = $state();

  onMount(() => { nameInput?.focus(); });

  // git-flow creates `<prefix><name>`: check that as the new branch.
  const nameError = $derived(name.trim() ? newBranchNameError(prefix + name.trim()) : null);
  const canStart = $derived(!!name.trim() && !nameError);

  function handleSubmit() {
    if (canStart) onStart(name.trim());
  }
</script>

<Modal title={flowStartTitle(flowType)} {onClose}>
  <p class="modal-desc">{flowStartDesc(flowType, baseBranch)}</p>

  <div class="modal-context-card">
    <span use:tooltip={ifCut(baseBranch)} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{baseBranch}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={ifCut(prefix + (name || '...'))} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{prefix}{name || '...'}</span></span>
  </div>

  <div class="modal-form-group">
    <label class="modal-field-label" for="flow-name">{t('flow.start.name')}</label>
    <div class="flow-name-input">
      <span class="flow-prefix">{prefix}</span>
      <input
        id="flow-name"
        class="flow-name"
        bind:this={nameInput}
        bind:value={name}
        onkeydown={(e) => { if (isSubmitEnter(e)) handleSubmit(); }}
        placeholder={t('flow.start.namePlaceholder')}
      />
    </div>
  </div>

  <div class="modal-footer">
    {#if nameError}
      <ModalWarning text={nameError} />
    {/if}

    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" onclick={handleSubmit} disabled={!canStart}>
        {flowStartTitle(flowType)}
      </button>
    </div>
  </div>
</Modal>

<style>
  .flow-name-input {
    display: flex;
    align-items: center;
    background: var(--input-bg);
    border: 1px solid var(--input-border, var(--border-color));
    border-radius: var(--radius-control);
    transition: border-color var(--motion-hover);
  }

  .flow-name-input:focus-within {
    border-color: var(--vscode-focusBorder, #007fd4);
  }

  .flow-prefix {
    padding: 0.6rem 0 0.6rem 1rem;
    font-size: inherit;
    color: var(--text-secondary);
    white-space: nowrap;
    user-select: none;
  }

  .flow-name {
    flex: 1;
    background: none;
    border: none;
    outline: none;
    padding: 0.6rem 1rem 0.6rem 0.2rem;
    font-size: inherit;
    font-family: inherit;
    color: var(--input-fg);
  }
</style>
