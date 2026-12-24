<script lang="ts">
  import { bannerSlide } from '../../lib/banner-slide';
  import { conflictOpLabel } from '../../lib/conflict-op-label';
  import { t } from '../../lib/i18n/index.svelte';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import type { OperationType, PausableOperation } from '../../lib/types';

  // A rebase (or another operation) that stopped with nothing in conflict.

  interface Props {
    operation: PausableOperation;
    /** The continue or abort under way. */
    pending: { kind: 'continue' | 'abort' } | null;
    onContinue: (operation: OperationType) => void;
  }

  let { operation, pending, onContinue }: Props = $props();
</script>

<div class="rebase-pause-banner banner-card" transition:bannerSlide>
  <i class="codicon codicon-debug-pause"></i>
  <span>{operation === 'rebase' ? t('rebase.pause.message') : t('sequence.pause.message', { operation: conflictOpLabel(operation) })}</span>
  <div class="rebase-pause-actions">
    <button class="banner-btn" disabled={!!pending} aria-busy={pending?.kind === 'continue'} onclick={() => onContinue(operation)}>
      {#if pending?.kind === 'continue'}<span class="spinner banner-spinner"></span>{/if}{t('rebase.pause.continue')}
    </button>
    <button class="banner-btn danger" disabled={!!pending} aria-busy={pending?.kind === 'abort'} onclick={() => modalStore.openAbortConfirm(operation)}>
      {#if pending?.kind === 'abort'}<span class="spinner banner-spinner"></span>{/if}{t('rebase.pause.abort')}
    </button>
  </div>
</div>

<style>
  /* ---- Rebase pause banner ---- */
  .rebase-pause-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    background: color-mix(in srgb, var(--status-purple) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-purple) 30%, transparent);
    color: var(--status-purple);
  }

  .rebase-pause-actions {
    display: flex;
    gap: 6px;
    margin-left: auto;
  }
</style>
