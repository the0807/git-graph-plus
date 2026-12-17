<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { isCommitHash, validateGitRefName } from '../../lib/utils/git-ref';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { worktreeFolder, folderName } from '../../lib/utils/worktree-folder';

  interface Props {
    defaultPath?: string;
    /** The branch (or commit) the menu was opened on. */
    startPoint?: string;
    onClose: () => void;
    onAdd: (path: string, branch?: string, newBranch?: string) => void;
  }

  type WorktreeMode = 'existing' | 'new';

  let { defaultPath = '', startPoint, onClose, onAdd }: Props = $props();

  const localBranches = $derived(branchStore.localBranches.map(b => b.name));
  const checkedOutBranches = $derived(new Set(branchStore.worktrees.map(w => w.branch).filter(Boolean)));
  const availableExistingBranches = $derived(localBranches.filter(b => !checkedOutBranches.has(b)));
  // A start point that is no local branch (a commit, HEAD) stays a choice
  // instead of being swapped for the first branch.
  const startAtOptions = $derived([
    ...(startPoint && !localBranches.includes(startPoint) ? [startPoint] : []),
    ...(localBranches.length > 0 ? localBranches : ['HEAD']),
  ]);

  // Opened on a branch no worktree has yet: that branch goes into the new
  // worktree. On one already checked out (the current branch), a new branch
  // starts from it.
  // svelte-ignore state_referenced_locally
  const startOnExisting = !!startPoint && availableExistingBranches.includes(startPoint);
  // svelte-ignore state_referenced_locally
  let existingBranch = $state(startOnExisting ? startPoint! : '');
  // svelte-ignore state_referenced_locally
  let startAt = $state((startOnExisting ? undefined : startPoint) ?? branchStore.currentBranch?.name ?? 'HEAD');
  // svelte-ignore state_referenced_locally
  let mode = $state<WorktreeMode>(startPoint && !startOnExisting ? 'new' : 'existing');
  let branchName = $state('');
  // svelte-ignore state_referenced_locally
  let location = $state(defaultPath);
  // Once the user types a location, it is theirs: picking a branch no longer rewrites it.
  let locationEdited = $state(false);
  let branchInput: HTMLInputElement | undefined = $state();

  const sourceRef = $derived(startAt || 'HEAD');
  const targetBranch = $derived(mode === 'new' ? branchName.trim() : existingBranch);
  const refLabel = (ref: string) => (isCommitHash(ref) ? shortHash(ref) : ref);

  $effect(() => {
    if (!startAtOptions.includes(startAt)) {
      startAt = startAtOptions[0] ?? 'HEAD';
    }
    if (!existingBranch || !availableExistingBranches.includes(existingBranch)) {
      existingBranch = availableExistingBranches[0] ?? '';
    }
    if (mode === 'existing' && availableExistingBranches.length === 0) {
      mode = 'new';
    }
  });

  $effect(() => {
    if (!defaultPath || locationEdited) return;
    location = targetBranch ? worktreeFolder(defaultPath, targetBranch) : defaultPath;
  });

  onMount(() => { if (mode === 'new') branchInput?.focus(); });

  const refError = $derived(mode === 'new' && branchName.trim() !== '' ? validateGitRefName(branchName.trim()) : null);
  const canSubmit = $derived(
    location.trim() !== ''
      && (mode === 'new'
        ? branchName.trim() !== '' && !refError
        : existingBranch !== '')
  );
  function handleSubmit() {
    if (!canSubmit) return;
    if (mode === 'new') {
      onAdd(location.trim(), sourceRef, branchName.trim());
    } else {
      onAdd(location.trim(), existingBranch);
    }
  }
  const submitOnEnter = (e: KeyboardEvent) => { if (e.key === 'Enter') handleSubmit(); };
</script>

<Modal title={t('worktree.addTitle')} {onClose}>
  <p class="modal-desc">{t('worktree.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={targetBranch || '...'} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{targetBranch || '...'}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={location.trim() || '...'} class="modal-pill modal-pill--target"><i class="codicon codicon-worktree"></i><span class="modal-pill-text">{folderName(location.trim()) || '...'}</span></span>
  </div>

  <div class="modal-form-group" role="radiogroup" aria-label={t('worktree.mode')}>
    <label class="modal-radio">
      <input type="radio" name="worktree-mode" value="existing" bind:group={mode} disabled={availableExistingBranches.length === 0} />
      <span>{t('worktree.useExisting')}</span>
    </label>
    <label class="modal-radio">
      <input type="radio" name="worktree-mode" value="new" bind:group={mode} />
      <span>{t('worktree.createNewBranch')}</span>
    </label>
  </div>

  {#if mode === 'existing'}
    <div class="modal-form-group">
      <div class="modal-field-label">{t('worktree.existingBranch')}</div>
      <ColorSelect
        options={availableExistingBranches.map(b => ({ value: b, label: b, color: '' }))}
        value={existingBranch}
        onChange={(v) => { existingBranch = v; }}
        showDot={false}
      />
    </div>
  {:else}
    <div class="modal-form-group">
      <div class="modal-field-label">{t('worktree.startAt')}</div>
      <ColorSelect
        options={startAtOptions.map(b => ({ value: b, label: refLabel(b), color: '' }))}
        value={startAt}
        onChange={(v) => { startAt = v; }}
        showDot={false}
      />
    </div>
    <div class="modal-form-group">
      <label class="modal-field-label" for="wt-branch">{t('worktree.branchName')}</label>
      <input id="wt-branch" class="modal-input" type="text" bind:value={branchName} bind:this={branchInput} placeholder={t('createBranch.namePlaceholder')} onkeydown={submitOnEnter} />
    </div>
  {/if}

  <div class="modal-form-group">
    <label class="modal-field-label" for="wt-location">{t('worktree.location')}</label>
    <input id="wt-location" class="modal-input location-input" type="text" bind:value={location} oninput={() => { locationEdited = true; }} onkeydown={submitOnEnter} />
  </div>

  {#if refError}
    <ModalWarning text={t(refError)} />
  {/if}
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" disabled={!canSubmit} onclick={handleSubmit}>{t('worktree.add')}</button>
  </div>
</Modal>

<style>
  .location-input {
    font-family: var(--vscode-editor-font-family, monospace);
  }
</style>
