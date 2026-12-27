<script lang="ts">
  import { onMount } from 'svelte';
  import { predictConflicts, type ConflictPrediction } from '../../lib/utils/conflict-prediction';
  import Modal from '../common/Modal.svelte';
  import ConflictStatus from './ConflictStatus.svelte';
  import CommitList from '../common/CommitList.svelte';
  import type { CommitListItem } from '../../lib/utils/commit-list-item';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  interface Props {
    /** The commit to revert, shown in the list under the card (like Cherry-pick). */
    commit: CommitListItem;
    branch: string;
    onClose: () => void;
    onRevert: (options: { noCommit: boolean; pushAfter: boolean }) => void;
  }

  let { commit, branch, onClose, onRevert }: Props = $props();
  let noCommit = $state(defaultsStore.current.revert.noCommit);
  let pushAfter = $state(defaultsStore.current.revert.pushAfter);
  let revertBtn: HTMLButtonElement | undefined = $state();
  let conflictPrediction = $state<ConflictPrediction | null>(null);

  onMount(() => {
    revertBtn?.focus();
    return predictConflicts(requestId => ({ type: 'predictConflicts', payload: { ours: 'HEAD', theirs: commit.hash + '^', mergeBase: commit.hash, requestId } }), p => { conflictPrediction = p; });
  });
</script>

<Modal title={t('revert.title')} {onClose} wide>
  <p class="modal-desc">{t('revert.desc')}</p>
  <div class="modal-context-card">
    <!-- Same card as Cherry-pick: the count here, the SHA in the list below. -->
    <span class="modal-pill modal-pill--danger"><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{t('common.commitCountOne')}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={ifCut(branch)} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branch}</span></span>
  </div>
  <CommitList commits={[commit]} label={t('revert.commits')} />
  <div class="modal-form-group">
    <label class="modal-checkbox">
      <input type="checkbox" bind:checked={noCommit} />
      <span>{t('revert.noCommit')}</span>
    </label>
  </div>
  {#if !noCommit}
    <div class="modal-form-group">
      <label class="modal-checkbox">
        <input type="checkbox" bind:checked={pushAfter} />
        <span>{t('revert.pushAfter')}</span>
      </label>
    </div>
  {/if}
  <div class="form-actions">
    <ConflictStatus prediction={conflictPrediction} operation="revert" />
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" bind:this={revertBtn} onclick={() => onRevert({ noCommit, pushAfter: !noCommit && pushAfter })}>{t('revert.revert')}</button>
  </div>
</Modal>

