<script lang="ts">
  import type { MergeMode } from '../../../../src/utils/modal-defaults';
  import ModalWarning from '../common/ModalWarning.svelte';
  import { onMount } from 'svelte';
  import CommitRangeList from '../common/CommitRangeList.svelte';
  import { requestFromHost } from '../../lib/utils/host-request';
  import { predictConflicts, type ConflictPrediction } from '../../lib/utils/conflict-prediction';
  import Modal from '../common/Modal.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import ConflictStatus from './ConflictStatus.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';
  import { refPill } from '../../lib/ref-pill';
  import { shortenRef } from '../../lib/utils/git-ref';

  interface Props {
    /** A full ref or a hash. */
    source: string;
    target: string;
    canDeleteSource?: boolean;
    onClose: () => void;
    onMerge: (options: { noFf: boolean; squash: boolean; message?: string; pushAfter: boolean; deleteSource: boolean }) => void;
  }

  let { source, target, canDeleteSource = false, onClose, onMerge }: Props = $props();
  const sourcePill = $derived(refPill(source));
  const targetPill = $derived(refPill(target));
  const MERGE_MESSAGE_TIMEOUT_MS = 30_000;
  let mergeMode = $state<MergeMode>(defaultsStore.current.merge.mode);
  let pushAfter = $state(defaultsStore.current.merge.pushAfter);
  let deleteSource = $state(defaultsStore.current.merge.deleteSource);
  let mergeBtn: HTMLButtonElement | undefined = $state();

  let conflictPrediction = $state<ConflictPrediction | null>(null);

  // Whether the merge brings in any commit (HEAD..source); null while loading.
  let hasIncoming = $state<boolean | null>(null);
  type MessageMode = Exclude<MergeMode, 'default'>;
  // The commit message of each type that always makes a commit, seeded with
  // git's own; the user's edits stay. Missing until it arrives (or when it
  // couldn't be read: the merge then commits with git's own message).
  let messages = $state<Partial<Record<MessageMode, { git: string; text: string }>>>({});
  const messageMode = $derived(mergeMode === 'default' ? null : mergeMode);
  const message = $derived(messageMode && hasIncoming === true ? messages[messageMode] : undefined);
  const canMerge = $derived(!message || message.text.trim().length > 0);

  // Asked for once its type is first chosen: git builds the squash one from
  // every incoming commit's log, which on a long-diverged branch is megabytes
  // nobody needs for another merge.
  const messageRequests = new Map<MessageMode, () => void>();
  $effect(() => {
    const mode = messageMode;
    if (!mode || messageRequests.has(mode)) return;
    const req = requestFromHost('mergeMessageData', requestId => ({ type: 'getMergeMessage', payload: { source, mode, requestId } }), MERGE_MESSAGE_TIMEOUT_MS);
    req.promise.then(({ message: git }) => { if (git) messages[mode] = { git, text: git }; }, () => {
      // Timed out: the merge commits with git's own message.
    });
    messageRequests.set(mode, req.cancel);
  });

  onMount(() => {
    mergeBtn?.focus();
    // A merge always lands on HEAD; `target` is only its label, which reads
    // "current branch" on a detached HEAD and isn't a ref.
    const stopPrediction = predictConflicts(requestId => ({ type: 'predictConflicts', payload: { ours: 'HEAD', theirs: source, requestId } }), p => { conflictPrediction = p; });
    return () => { messageRequests.forEach(cancel => cancel()); stopPrediction(); };
  });

  function merge() {
    if (!canMerge) return;
    // An untouched no-ff message is left to git, which writes the same one.
    const untouched = mergeMode === 'no-ff' && message?.text === message?.git;
    onMerge({
      noFf: mergeMode === 'no-ff', squash: mergeMode === 'squash',
      message: untouched ? undefined : message?.text,
      pushAfter, deleteSource: canDeleteSource && deleteSource,
    });
  }
</script>

<Modal title={t('merge.title')} {onClose} wide={hasIncoming === true}>
  <p class="modal-desc">{t('merge.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={sourcePill.tip ?? ifCut(sourcePill.label)} class="modal-pill modal-pill--source"><i class="codicon codicon-{sourcePill.icon}"></i><span class="modal-pill-text">{sourcePill.label}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={targetPill.tip ?? ifCut(targetPill.label)} class="modal-pill modal-pill--target"><i class="codicon codicon-{targetPill.icon}"></i><span class="modal-pill-text">{targetPill.label}</span></span>
  </div>
  <CommitRangeList
    range={{ kind: 'between', from: 'HEAD', to: source }}
    label={t('merge.commits')}
    emptyText={t('merge.noCommits')}
    onLoad={commits => { hasIncoming = commits === null ? null : commits.length > 0; }}
  />
  <div class="modal-form-group">
    <span class="modal-field-label" id="merge-merge-type-label">{t('merge.mergeType')}</span>
    <ColorSelect labelledby="merge-merge-type-label"
      options={[
        { value: 'default', label: t('merge.default'), color: 'var(--action-green)' },
        { value: 'no-ff', label: t('merge.noFf'), color: 'var(--action-blue)', flag: '--no-ff' },
        { value: 'squash', label: t('merge.squash'), color: 'var(--action-purple)', warning: tHtml('merge.squashWarning'), flag: '--squash' },
      ]}
      value={mergeMode}
      onChange={(v) => { mergeMode = v; }}
    />
  </div>
  {#if message}
    <div class="modal-form-group">
      <label class="modal-field-label" for="merge-message">{t('squash.message')}</label>
      <textarea id="merge-message" class="modal-input modal-message" rows="8" bind:value={message.text}></textarea>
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

