<script lang="ts">
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import ModalWarning from '../common/ModalWarning.svelte';
  import { onMount } from 'svelte';
  import { requestFromHost, type HostRequest, type ResponsePayload } from '../../lib/utils/host-request';
  import Modal from '../common/Modal.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import ChoiceCards, { type ChoiceCard } from '../common/ChoiceCards.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { isCommitHash } from '../../lib/utils/git-ref';
  import { newBranchNameError } from '../../lib/utils/new-branch-name';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { worktreeFolder, parentFolder } from '../../lib/utils/worktree-folder';
  import { lastSegment } from '../../../../src/utils/path';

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
  // The folder new worktrees go in: the default, or one picked with Browse.
  // svelte-ignore state_referenced_locally
  let basePath = $state(defaultPath);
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
    if (!basePath || locationEdited) return;
    location = targetBranch ? worktreeFolder(basePath, targetBranch) : basePath;
  });

  // The dialog waits on the user, so the wait is long; closing the modal stops it.
  const PICK_FOLDER_TIMEOUT_MS = 30 * 60_000;
  let pickRequest: HostRequest<ResponsePayload<'folderPicked'>> | null = null;
  function browse() {
    pickRequest?.cancel();
    // Open in the folder the worktree goes in (a typed path's parent: the
    // worktree folder itself does not exist yet).
    const from = locationEdited ? parentFolder(location.trim()) : basePath;
    const req = requestFromHost('folderPicked', requestId => ({ type: 'pickFolder', payload: { requestId, defaultPath: from || undefined } }), PICK_FOLDER_TIMEOUT_MS);
    pickRequest = req;
    req.promise.then(({ path }) => {
      if (!path) return;
      // The picked folder holds the worktree, named after its branch as before.
      basePath = path;
      locationEdited = false;
      if (!targetBranch) location = path;
    }, () => { /* timed out: the dialog was left open; nothing to fill in */ });
  }
  $effect(() => () => pickRequest?.cancel());

  onMount(() => { if (mode === 'new') branchInput?.focus(); });

  const refError = $derived(mode === 'new' ? newBranchNameError(branchName) : null);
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
  const modeCards = $derived<ChoiceCard<WorktreeMode>[]>([
    {
      value: 'existing',
      icon: 'codicon-git-branch',
      title: t('worktree.useExisting'),
      // Git opens a branch in one worktree at a time.
      ...(availableExistingBranches.length > 0
        ? { detail: t('worktree.useExistingHint') }
        : { detail: t('worktree.noFreeBranch'), detailMuted: true, disabled: true }),
    },
    { value: 'new', icon: 'codicon-git-branch-create', title: t('worktree.createNewBranch'), flag: '-b', detail: t('worktree.createNewBranchHint') },
  ]);
  const submitOnEnter = (e: KeyboardEvent) => { if (isSubmitEnter(e)) handleSubmit(); };
</script>

<Modal title={t('worktree.addTitle')} {onClose}>
  <p class="modal-desc">{t('worktree.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={ifCut(targetBranch || '...')} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{targetBranch || '...'}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={location.trim() || '...'} class="modal-pill modal-pill--target"><i class="codicon codicon-worktree"></i><span class="modal-pill-text">{lastSegment(location.trim()) || '...'}</span></span>
  </div>

  <div class="modal-form-group">
    <ChoiceCards options={modeCards} value={mode} onChange={(v) => { mode = v; }} ariaLabel={t('worktree.mode')} />
  </div>

  {#if mode === 'existing'}
    <div class="modal-form-group">
      <div class="modal-field-label" id="worktree-existing-branch-label">{t('worktree.existingBranch')}</div>
      <ColorSelect labelledby="worktree-existing-branch-label"
        options={availableExistingBranches.map(b => ({ value: b, label: b, color: '' }))}
        value={existingBranch}
        onChange={(v) => { existingBranch = v; }}
        showDot={false}
      />
    </div>
  {:else}
    <div class="modal-form-group">
      <div class="modal-field-label" id="worktree-start-at-label">{t('worktree.startAt')}</div>
      <ColorSelect labelledby="worktree-start-at-label"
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
    <div class="location-row">
      <input id="wt-location" class="modal-input location-input" type="text" bind:value={location} oninput={() => { locationEdited = true; }} onkeydown={submitOnEnter} />
      {#if uiStore.canPickFolder}
        <button type="button" onclick={browse}>{t('worktree.browse')}</button>
      {/if}
    </div>
  </div>

  <div class="modal-footer">
    {#if refError}
      <ModalWarning text={refError} />
    {/if}
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" disabled={!canSubmit} onclick={handleSubmit}>{t('worktree.add')}</button>
    </div>
  </div>
</Modal>

<style>
  .location-row {
    display: flex;
    gap: 0.6rem;
  }

  .location-input {
    flex: 1;
    min-width: 0;
    font-family: var(--vscode-editor-font-family, monospace);
  }

  .location-row button {
    flex-shrink: 0;
  }
</style>
