<script lang="ts">
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import CommitList from '../common/CommitList.svelte';
  import { commitListItem } from '../../lib/utils/commit-list-item';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { validateGitRefName } from '../../lib/utils/git-ref';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  interface Props {
    startPoint: string;
    subject?: string;
    editableStartPoint?: boolean;
    onClose: () => void;
    onCreate: (name: string, startPoint: string, checkout: boolean, publish: boolean) => void;
  }

  let { startPoint: initialStartPoint, editableStartPoint = false, onClose, onCreate }: Props = $props();
  let name = $state('');
  // svelte-ignore state_referenced_locally
  let startPoint = $state(initialStartPoint);
  let checkout = $state(defaultsStore.current.createBranch.checkout);
  let publish = $state(defaultsStore.current.createBranch.publish);
  let nameInput: HTMLInputElement | undefined = $state();
  const isStartPointHash = $derived(/^[0-9a-f]{7,40}$/i.test(startPoint));
  const commitItem = $derived(commitListItem(startPoint));
  const branchExists = $derived(name.trim() !== '' && branchStore.localBranches.some(b => b.name === name.trim()));
  const tagConflict = $derived(name.trim() !== '' && !branchExists && branchStore.tags.some(tag => tag.name === name.trim()));
  const refError = $derived(name.trim() !== '' ? validateGitRefName(name.trim()) : null);

  onMount(() => { nameInput?.focus(); });

  function handleSubmit() {
    const trimmed = name.trim();
    if (!trimmed || branchExists || tagConflict || refError) { return; }
    onCreate(trimmed, startPoint.trim() || 'HEAD', checkout, publish);
  }
</script>

<Modal title={t('createBranch.title')} {onClose} wide={!!commitItem}>
  <p class="modal-desc">{t('createBranch.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={isStartPointHash ? shortHash(startPoint) : startPoint} class="modal-pill modal-pill--source"><i class="codicon {isStartPointHash ? 'codicon-git-commit' : 'codicon-git-branch'}"></i><span class="modal-pill-text">{isStartPointHash ? shortHash(startPoint) : startPoint}</span></span>
    <i class="codicon codicon-arrow-right" style="color: var(--text-secondary);"></i>
    <span use:tooltip={name.trim() || '...'} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{name.trim() || '...'}</span></span>
  </div>
  {#if commitItem}<CommitList commits={[commitItem]} />{/if}
  {#if editableStartPoint}
    <div class="modal-form-group">
      <label class="modal-field-label" for="create-branch-start-point">{t('createBranch.startPoint')}</label>
      <input
        class="modal-input"
        id="create-branch-start-point"
        type="text"
        bind:value={startPoint}
        placeholder="HEAD"
        onkeydown={(e) => { if (e.key === 'Enter') handleSubmit(); }}
      />
    </div>
  {/if}
  <div class="modal-form-group">
    <label class="modal-field-label" for="create-branch-name">{t('createBranch.name')}</label>
    <input
      class="modal-input"
      id="create-branch-name"
      type="text"
      bind:this={nameInput}
      bind:value={name}
      placeholder={t('createBranch.namePlaceholder')}
      onkeydown={(e) => { if (e.key === 'Enter') handleSubmit(); }}
    />
  </div>
  <div class="modal-form-group">
    <label class="modal-checkbox">
      <input type="checkbox" bind:checked={checkout} />
      <span>{t('createBranch.checkout')}</span>
    </label>
  </div>
  <div class="modal-form-group">
    <label class="modal-checkbox">
      <input type="checkbox" bind:checked={publish} />
      <span>{t('createBranch.publish')}</span>
      <span class="modal-flag-badge">-u</span>
    </label>
  </div>
  {#if branchExists}
    <p class="modal-warning" role="alert"><i class="codicon codicon-warning"></i>{t('createBranch.branchExists', { name: name.trim() })}</p>
  {:else if tagConflict}
    <p class="modal-warning" role="alert"><i class="codicon codicon-warning"></i>{t('createBranch.tagConflict', { name: name.trim() })}</p>
  {:else if refError}
    <p class="modal-warning" role="alert"><i class="codicon codicon-warning"></i>{t(refError)}</p>
  {/if}
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" onclick={handleSubmit} disabled={!name.trim() || branchExists || tagConflict || !!refError}>{checkout ? t('createBranch.createAndCheckout') : t('createBranch.create')}</button>
  </div>
</Modal>
