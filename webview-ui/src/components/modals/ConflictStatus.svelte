<script lang="ts">
  import ConflictFilesPopover from '../common/ConflictFilesPopover.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import type { ConflictPrediction } from '../../lib/types';

  // The conflict check shown next to a modal's buttons (merge, rebase,
  // cherry-pick, revert): checking, conflicts, none, or could not check.
  const LABELS = {
    merge: { checking: 'merge.checkingConflicts', conflict: 'merge.conflictWarning', none: 'merge.noConflict' },
    rebase: { checking: 'rebase.checkingConflicts', conflict: 'rebase.conflictWarning', none: 'rebase.noConflict' },
    cherryPick: { checking: 'cherryPick.checkingConflicts', conflict: 'cherryPick.conflictWarning', none: 'cherryPick.noConflict' },
    revert: { checking: 'revert.checkingConflicts', conflict: 'revert.conflictWarning', none: 'revert.noConflict' },
  } as const;

  interface Props {
    /** null while the host is still checking. */
    prediction: ConflictPrediction | null;
    operation: keyof typeof LABELS;
  }

  let { prediction, operation }: Props = $props();
  const labels = $derived(LABELS[operation]);
</script>

<div
  class="conflict-status"
  class:is-warning={prediction?.hasConflict}
  class:is-success={prediction !== null && !prediction.hasConflict && !prediction.unknown}
>
  {#if prediction === null}
    <span class="spinner"></span>
    <span>{t(labels.checking)}</span>
  {:else if prediction.unknown}
    <i class="codicon codicon-question"></i>
    <span>{t('common.conflictCheckUnavailable')}</span>
  {:else if prediction.hasConflict}
    <ConflictFilesPopover files={prediction.files} truncated={prediction.truncated}>
      <i class="codicon codicon-warning"></i>
      <span>{t(labels.conflict, { count: String(prediction.files.length) })}</span>
    </ConflictFilesPopover>
    {#if prediction.truncated}<span class="conflict-truncated">({t('rebase.predictionTruncated')})</span>{/if}
  {:else}
    <i class="codicon codicon-check modal-status-check"></i>
    <span>{t(labels.none)}</span>
    {#if prediction.truncated}<span class="conflict-truncated">({t('rebase.predictionTruncated')})</span>{/if}
  {/if}
</div>

<style>
  .conflict-status {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: inherit;
    margin-right: auto;
    color: var(--text-secondary);
  }

  .conflict-status.is-warning { color: var(--status-warning); }
  .conflict-status.is-success { color: var(--status-success); }
  .conflict-truncated { color: var(--text-secondary); font-size: 0.9em; }
</style>
