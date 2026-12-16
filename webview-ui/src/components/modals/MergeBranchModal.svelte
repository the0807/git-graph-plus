<script lang="ts">
  import { onMount } from 'svelte';
  import CommitList from '../common/CommitList.svelte';
  import { requestFromHost } from '../../lib/utils/host-request';
  import { buildDefaultSquashMessage } from '../../lib/utils/squash';
  import type { Commit } from '../../lib/types';
  import { predictConflicts, type ConflictPrediction } from '../../lib/utils/conflict-prediction';
  import Modal from '../common/Modal.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import ConflictStatus from './ConflictStatus.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';
  import { isCommitHash, shortenRef } from '../../lib/utils/git-ref';

  interface Props {
    source: string;
    target: string;
    canDeleteSource?: boolean;
    onClose: () => void;
    onMerge: (options: { noFf: boolean; ffOnly: boolean; squash: boolean; message?: string; pushAfter: boolean; deleteSource: boolean }) => void;
  }

  let { source, target, canDeleteSource = false, onClose, onMerge }: Props = $props();
  const MERGE_COMMITS_TIMEOUT_MS = 30_000;
  let mergeMode = $state<'default' | 'no-ff' | 'squash'>(defaultsStore.current.merge.mode);
  let pushAfter = $state(defaultsStore.current.merge.pushAfter);
  let deleteSource = $state(defaultsStore.current.merge.deleteSource);
  let mergeBtn: HTMLButtonElement | undefined = $state();

  let conflictPrediction = $state<ConflictPrediction | null>(null);

  // The commits the merge brings in (HEAD..source, newest first); null while loading.
  let incoming = $state<{ commits: Commit[]; total: number } | null>(null);
  // The squash commit's message, seeded like the Squash modal (every brought-in
  // commit's message, oldest first) once the list arrives; the user's edits stay.
  let squashMessage = $state('');
  const squash = $derived(mergeMode === 'squash');
  const showSquashMessage = $derived(squash && !!incoming && incoming.commits.length > 0);
  const canMerge = $derived(!showSquashMessage || squashMessage.trim().length > 0);

  onMount(() => {
    mergeBtn?.focus();
    const req = requestFromHost('mergeCommitsData', requestId => ({ type: 'getMergeCommits', payload: { source, requestId } }), MERGE_COMMITS_TIMEOUT_MS);
    req.promise.then(({ commits, total }) => {
      incoming = { commits, total };
      squashMessage = buildDefaultSquashMessage(commits.filter(c => c.parents.length <= 1).reverse());
    }, () => {
      // Timed out: no list, and a squash commits with git's own message.
      incoming = { commits: [], total: 0 };
    });
    const stopPrediction = predictConflicts(requestId => ({ type: 'predictConflicts', payload: { ours: target, theirs: source, requestId } }), p => { conflictPrediction = p; });
    return () => { req.cancel(); stopPrediction(); };
  });

  function merge() {
    if (!canMerge) return;
    onMerge({
      noFf: mergeMode === 'no-ff', ffOnly: false, squash,
      message: showSquashMessage ? squashMessage : undefined,
      pushAfter, deleteSource: canDeleteSource && deleteSource,
    });
  }
</script>

<Modal title={t('merge.title')} {onClose} wide>
  <p class="modal-desc">{t('merge.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={shortenRef(source)} class="modal-pill modal-pill--source"><i class="codicon {isCommitHash(source) ? 'codicon-git-commit' : 'codicon-git-branch'}"></i><span class="modal-pill-text">{shortenRef(source)}</span></span>
    <i class="codicon codicon-arrow-right" style="color: var(--text-secondary);"></i>
    <span use:tooltip={shortenRef(target)} class="modal-pill modal-pill--target"><i class="codicon {isCommitHash(target) ? 'codicon-git-commit' : 'codicon-git-branch'}"></i><span class="modal-pill-text">{shortenRef(target)}</span></span>
  </div>
  {#if incoming === null}
    <p class="modal-desc merge-loading"><span class="spinner"></span>{t('squash.loading')}</p>
  {:else if incoming.commits.length > 0}
    <CommitList commits={incoming.commits.map(c => ({
      hash: c.hash, abbreviatedHash: c.abbreviatedHash, subject: c.subject, author: c.author.name, date: c.author.date,
    }))} />
    {#if incoming.total > incoming.commits.length}
      <p class="modal-desc">{t('merge.moreCommits', { count: String(incoming.total - incoming.commits.length) })}</p>
    {/if}
  {/if}
  <div class="modal-form-group">
    <span class="modal-field-label">{t('merge.mergeType')}</span>
    <ColorSelect
      options={[
        { value: 'default', label: t('merge.default'), color: '#4caf50' },
        { value: 'no-ff', label: t('merge.noFf'), color: '#2196f3', flag: '--no-ff' },
        { value: 'squash', label: t('merge.squash'), color: '#9c27b0', warning: t('merge.squashWarning'), flag: '--squash' },
      ]}
      value={mergeMode}
      onChange={(v) => { mergeMode = v as typeof mergeMode; }}
    />
  </div>
  {#if showSquashMessage}
    <div class="modal-form-group">
      <label class="modal-field-label" for="merge-squash-message">{t('squash.message')}</label>
      <textarea id="merge-squash-message" class="modal-input merge-squash-textarea" rows="8" bind:value={squashMessage}></textarea>
    </div>
  {/if}
  <div class="modal-form-group">
    <label class="modal-checkbox">
      <input type="checkbox" bind:checked={pushAfter} />
      <span>{t('merge.pushAfter')}</span>
    </label>
  </div>
  {#if canDeleteSource}
    <div class="modal-form-group">
      <label class="modal-checkbox">
        <input type="checkbox" bind:checked={deleteSource} />
        <span>{t('merge.deleteSource', { branch: source })}</span>
        <span class="modal-flag-badge">--delete</span>
      </label>
    </div>
  {/if}
  {#if canDeleteSource && deleteSource}
    <p class="modal-warning" role="alert"><i class="codicon codicon-warning"></i><span>{@html t('merge.deleteSourceWarning')}</span></p>
  {/if}
  <div class="form-actions">
    <ConflictStatus prediction={conflictPrediction} operation="merge" />
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" bind:this={mergeBtn} disabled={!canMerge} onclick={merge}>{t('merge.merge')}</button>
  </div>
</Modal>

<style>
  .merge-loading {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .merge-squash-textarea {
    width: 100%;
    min-height: 9em;
    resize: vertical;
    font-family: var(--vscode-editor-font-family, monospace);
    overflow-y: auto;
  }
</style>

