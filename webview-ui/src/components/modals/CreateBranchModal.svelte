<script lang="ts">
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import { isCommitHash } from '../../lib/utils/git-ref';
  import ModalWarning from '../common/ModalWarning.svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import CommitList from '../common/CommitList.svelte';
  import { commitListItem } from '../../lib/utils/commit-list-item';
  import { t } from '../../lib/i18n/index.svelte';
  import { remoteOptions } from '../../lib/remote-address';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { newBranchNameError } from '../../lib/utils/new-branch-name';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  interface Props {
    startPoint: string;
    onClose: () => void;
    onCreate: (name: string, startPoint: string, checkout: boolean, publish: boolean, publishRemote?: string) => void;
  }

  let { startPoint, onClose, onCreate }: Props = $props();
  let name = $state('');
  let checkout = $state(defaultsStore.current.createBranch.checkout);
  let publish = $state(defaultsStore.current.createBranch.publish);
  const remoteNames = $derived(branchStore.remotes.map(r => r.name));
  const asksRemote = $derived(publish && remoteNames.length > 1);
  // Null until picked: the remotes may arrive after the modal opened.
  let pickedRemote = $state<string | null>(null);
  const publishRemote = $derived((pickedRemote && remoteNames.includes(pickedRemote) ? pickedRemote : branchStore.currentPushRemote) ?? undefined);
  let nameInput: HTMLInputElement | undefined = $state();
  const isStartPointHash = $derived(isCommitHash(startPoint));
  const commitItem = $derived(commitListItem(startPoint));
  const nameError = $derived(newBranchNameError(name));

  onMount(() => { nameInput?.focus(); });

  function handleSubmit() {
    const trimmed = name.trim();
    if (!trimmed || nameError) { return; }
    onCreate(trimmed, startPoint.trim() || 'HEAD', checkout, publish, asksRemote ? publishRemote : undefined);
  }
</script>

<Modal title={t('createBranch.title')} {onClose} wide={!!commitItem}>
  <p class="modal-desc">{t('createBranch.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={isStartPointHash ? startPoint : ifCut(startPoint)} class="modal-pill modal-pill--source"><i class="codicon {isStartPointHash ? 'codicon-git-commit' : 'codicon-git-branch'}"></i><span class="modal-pill-text">{isStartPointHash ? shortHash(startPoint) : startPoint}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={ifCut(name.trim() || '...')} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{name.trim() || '...'}</span></span>
  </div>
  {#if commitItem}<CommitList commits={[commitItem]} label={t('createBranch.commit')} />{/if}
  {#if asksRemote && publishRemote}
    <div class="modal-form-group">
      <div class="modal-field-label" id="create-branch-remote-label">{t('createBranch.remote')}</div>
      <ColorSelect labelledby="create-branch-remote-label"
        options={remoteOptions(remoteNames)}
        value={publishRemote}
        onChange={(v) => { pickedRemote = v; }}
        showDot={false}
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
      onkeydown={(e) => { if (isSubmitEnter(e)) handleSubmit(); }}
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
  <div class="modal-footer">
    {#if nameError}
      <ModalWarning text={nameError} />
    {/if}
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" onclick={handleSubmit} disabled={!name.trim() || !!nameError}>{checkout ? t('createBranch.createAndCheckout') : t('createBranch.create')}</button>
    </div>
  </div>
</Modal>
