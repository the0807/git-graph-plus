<script lang="ts">
  import type { ResetMode } from '../../lib/types';
  import ModalWarning from '../common/ModalWarning.svelte';
  import { requestFromHost } from '../../lib/utils/host-request';
  import { onMount } from 'svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import Modal from '../common/Modal.svelte';
  import CommitList from '../common/CommitList.svelte';
  import CommitRangeList from '../common/CommitRangeList.svelte';
  import { commitListItem } from '../../lib/utils/commit-list-item';
  import ColorSelect from '../common/ColorSelect.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  /** How long to wait for the lost-commits count before showing no warning. */
  const RESET_IMPACT_TIMEOUT_MS = 30_000;

  interface Props {
    hash: string;
    branchName?: string;
    defaultMode?: ResetMode;
    onConfirm: (mode: ResetMode) => void;
    onClose: () => void;
  }

  let { hash, branchName, defaultMode = defaultsStore.current.reset.mode, onConfirm, onClose }: Props = $props();

  // Seed from the resolved default once. We intentionally do NOT keep this in
  // sync with defaultMode afterwards: that prop's default resolves to a
  // reactive store value, so a settings push while the modal is open would
  // re-run the sync effect and clobber the mode the user just picked. The modal
  // remounts per open, so a fresh default is applied each time anyway.
  // svelte-ignore state_referenced_locally
  let resetMode = $state<ResetMode>(defaultMode);
  const commitItem = $derived(commitListItem(hash));

  // Commits of the current branch that resetting to a commit outside its
  // history would drop (left only in the reflog). Asked of git, not counted
  // from the loaded graph, so paging and filters can't skew it.
  let lostCommits = $state(0);
  onMount(() => {
    // Best effort: without an answer the modal simply shows no warning.
    const req = requestFromHost('resetImpact', requestId => ({ type: 'getResetImpact', payload: { ref: hash, requestId } }), RESET_IMPACT_TIMEOUT_MS);
    req.promise.then(({ lost, isAncestor }) => { lostCommits = isAncestor ? 0 : lost; }, () => {
      // No reply: the reset goes ahead without the lost-commits warning.
    });
    return req.cancel;
  });
</script>

<Modal title={t('reset.modalTitle')} {onClose} wide>
  <p class="modal-desc">{t('reset.desc')}</p>
  <div class="modal-context-card">
    {#if branchName}
      <span use:tooltip={ifCut(branchName)} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branchName}</span></span>
      <i class="codicon codicon-arrow-right modal-arrow"></i>
    {/if}
    <span use:tooltip={hash} class="modal-pill modal-pill--target"><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{shortHash(hash)}</span></span>
  </div>
  {#if commitItem}<CommitList commits={[commitItem]} label={t('reset.target')} />{/if}
  <!-- The branch's commits the target doesn't have: they leave the branch
       (and, when the target is outside its history, survive only in the reflog). -->
  <CommitRangeList range={{ kind: 'between', from: hash, to: 'HEAD' }} label={t('reset.commits')} />
  <div class="modal-form-group">
    <div class="modal-field-label" id="reset-reset-type-label">{t('reset.resetType')}</div>
    <ColorSelect labelledby="reset-reset-type-label"
      options={[
        { value: 'soft',  label: t('reset.softOption'),  color: 'var(--action-green)', flag: '--soft' },
        { value: 'mixed', label: t('reset.mixedOption'), color: 'var(--action-orange)', flag: '--mixed' },
        { value: 'hard',  label: t('reset.hardOption'),  color: 'var(--action-red)', warning: tHtml('reset.hardWarning'), flag: '--hard' },
      ]}
      value={resetMode}
      onChange={(v) => { resetMode = v; }}
    />
  </div>
  <div class="modal-footer">
    {#if lostCommits > 0}
      <ModalWarning html={tHtml('reset.lostCommitsWarning', { branch: branchName ?? 'HEAD', count: String(lostCommits) })} />
    {/if}
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <!-- --hard discards uncommitted changes for good: red like the other
           destructive buttons, and (not being .primary) Enter can't run it. -->
      <button class={resetMode === 'hard' ? 'danger-btn' : 'primary'} onclick={() => { onConfirm(resetMode); onClose(); }}>
        {t('reset.resetBtn')}
      </button>
    </div>
  </div>
</Modal>
