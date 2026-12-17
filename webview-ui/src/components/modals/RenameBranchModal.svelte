<script lang="ts">
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import ModalWarning from '../common/ModalWarning.svelte';
  import { untrack } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { validateGitRefName } from '../../lib/utils/git-ref';

  interface Props {
    oldName: string;
    onClose: () => void;
    onRename: (newName: string) => void;
  }

  let { oldName, onClose, onRename }: Props = $props();
  let newName = $state(untrack(() => oldName));
  // Checked and sent trimmed, so what was validated is what git gets.
  const trimmed = $derived(newName.trim());
  const refError = $derived(trimmed !== '' ? validateGitRefName(trimmed) : null);
  const canSubmit = $derived(trimmed.length > 0 && trimmed !== oldName && !refError);

  function submit() {
    if (canSubmit) onRename(trimmed);
  }
</script>

<Modal title={t('renameBranch.title')} {onClose}>
  <div class="modal-context-card">
    <span use:tooltip={oldName} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{oldName}</span></span>
  </div>
  <div class="modal-form-group">
    <label class="modal-field-label" for="rename-branch-input">{t('renameBranch.newName')}</label>
    <!-- svelte-ignore a11y_autofocus -->
    <input id="rename-branch-input" class="modal-input" type="text" bind:value={newName} autofocus
      onkeydown={(e) => { if (isSubmitEnter(e)) submit(); }} />
  </div>
  {#if refError}
    <ModalWarning text={t(refError)} />
  {/if}
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" disabled={!canSubmit} onclick={submit}>{t('renameBranch.rename')}</button>
  </div>
</Modal>
