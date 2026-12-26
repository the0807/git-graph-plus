<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import { onMount } from 'svelte';
  import CommitRangeList from '../common/CommitRangeList.svelte';
  import { requestFromHost } from '../../lib/utils/host-request';
  import { predictConflicts, type ConflictPrediction } from '../../lib/utils/conflict-prediction';
  import Modal from '../common/Modal.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import ConflictStatus from './ConflictStatus.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';
  import { isCommitHash, shortenRef } from '../../lib/utils/git-ref';

  interface Props {
    /** A full ref or a hash. */
    source: string;
    target: string;
    canDeleteSource?: boolean;
    onClose: () => void;
    onMerge: (options: { noFf: boolean; squash: boolean; message?: string; pushAfter: boolean; deleteSource: boolean }) => void;
  }

  let { source, target, canDeleteSource = false, onClose, onMerge }: Props = $props();
  const SQUASH_MESSAGE_TIMEOUT_MS = 30_000;
  let mergeMode = $state<'default' | 'no-ff' | 'squash'>(defaultsStore.current.merge.mode);
  let pushAfter = $state(defaultsStore.current.merge.pushAfter);
  let deleteSource = $state(defaultsStore.current.merge.deleteSource);
  let mergeBtn: HTMLButtonElement | undefined = $state();

  let conflictPrediction = $state<ConflictPrediction | null>(null);

  // Whether the merge brings in any commit (HEAD..source); null while loading.
  let hasIncoming = $state<boolean | null>(null);
  // The squash commit's message, seeded with git's own SQUASH_MSG; the user's
  // edits stay. Null until it arrives (or when it couldn't be read: the
  // squash then commits with git's own message).
  let squashMessage = $state<string | null>(null);
  const squash = $derived(mergeMode === 'squash');
  const showSquashMessage = $derived(squash && hasIncoming === true && squashMessage !== null);
  const canMerge = $derived(!showSquashMessage || (squashMessage ?? '').trim().length > 0);

  // Asked for once squash is first chosen: git builds it from every incoming
  // commit's log, which on a long-diverged branch is megabytes nobody needs
  // for a plain or no-ff merge.
  let squashMessageRequested = false;
  let cancelSquashMessage = () => {};
  $effect(() => {
    if (!squash || squashMessageRequested) return;
    squashMessageRequested = true;
    const req = requestFromHost('squashMergeMessageData', requestId => ({ type: 'getSquashMergeMessage', payload: { source, requestId } }), SQUASH_MESSAGE_TIMEOUT_MS);
    req.promise.then(({ message }) => { if (message) squashMessage = message; }, () => {
      // Timed out: a squash commits with git's own message.
    });
    cancelSquashMessage = req.cancel;
  });

  onMount(() => {
    mergeBtn?.focus();
    // A merge always lands on HEAD; `target` is only its label, which reads
    // "current branch" on a detached HEAD and isn't a ref.
    const stopPrediction = predictConflicts(requestId => ({ type: 'predictConflicts', payload: { ours: 'HEAD', theirs: source, requestId } }), p => { conflictPrediction = p; });
    return () => { cancelSquashMessage(); stopPrediction(); };
  });

  function merge() {
    if (!canMerge) return;
    onMerge({
      noFf: mergeMode === 'no-ff', squash,
      message: showSquashMessage ? squashMessage ?? undefined : undefined,
      pushAfter, deleteSource: canDeleteSource && deleteSource,
    });
  }
</script>

<Modal title={t('merge.title')} {onClose} wide>
  <p class="modal-desc">{t('merge.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={shortenRef(source)} class="modal-pill modal-pill--source"><i class="codicon {isCommitHash(source) ? 'codicon-git-commit' : 'codicon-git-branch'}"></i><span class="modal-pill-text">{shortenRef(source)}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={shortenRef(target)} class="modal-pill modal-pill--target"><i class="codicon {isCommitHash(target) ? 'codicon-git-commit' : 'codicon-git-branch'}"></i><span class="modal-pill-text">{shortenRef(target)}</span></span>
  </div>
  <CommitRangeList
    range={{ kind: 'between', from: 'HEAD', to: source }}
    label={t('merge.commits')}
    emptyText={t('merge.noCommits')}
    onLoad={commits => { hasIncoming = commits === null ? null : commits.length > 0; }}
  />
  <div class="modal-form-group">
    <span class="modal-field-label">{t('merge.mergeType')}</span>
    <ColorSelect
      options={[
        { value: 'default', label: t('merge.default'), color: 'var(--action-green)' },
        { value: 'no-ff', label: t('merge.noFf'), color: 'var(--action-blue)', flag: '--no-ff' },
        { value: 'squash', label: t('merge.squash'), color: 'var(--action-purple)', warning: tHtml('merge.squashWarning'), flag: '--squash' },
      ]}
      value={mergeMode}
      onChange={(v) => { mergeMode = v; }}
    />
  </div>
  {#if showSquashMessage}
    <div class="modal-form-group">
      <label class="modal-field-label" for="merge-squash-message">{t('squash.message')}</label>
      <textarea id="merge-squash-message" class="modal-input modal-message" rows="8" bind:value={() => squashMessage ?? '', v => { squashMessage = v; }}></textarea>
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
        <span>{t('merge.deleteSource', { branch: shortenRef(source) })}</span>
        <span class="modal-flag-badge">--delete</span>
      </label>
    </div>
  {/if}
  <div class="modal-footer">
    {#if canDeleteSource && deleteSource}
      <ModalWarning html={tHtml('merge.deleteSourceWarning')} />
    {/if}
    <div class="form-actions">
      <ConflictStatus prediction={conflictPrediction} operation="merge" />
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" bind:this={mergeBtn} disabled={!canMerge} onclick={merge}>{t('merge.merge')}</button>
    </div>
  </div>
</Modal>

