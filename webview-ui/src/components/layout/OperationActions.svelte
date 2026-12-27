<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import type { OperationType } from '../../lib/types';

  // Aborting or continuing the merge, rebase, ... that stopped.

  interface Props {
    operation: OperationType;
    /** The continue or abort under way. */
    pending: { kind: 'continue' | 'abort' } | null;
    continueLabel?: string;
    /** False while something is left to do first. */
    ready?: boolean;
    onContinue: (operation: OperationType) => void;
  }

  let { operation, pending, continueLabel = t('operation.continue'), ready = true, onContinue }: Props = $props();
</script>

<button class="banner-btn danger" disabled={!!pending} aria-busy={pending?.kind === 'abort'} onclick={() => modalStore.openAbortConfirm(operation)}>
  {#if pending?.kind === 'abort'}<span class="spinner banner-spinner"></span>{/if}{t('conflict.abort')}
</button>
<button class="banner-btn primary" disabled={!!pending || !ready} aria-busy={pending?.kind === 'continue'} onclick={() => onContinue(operation)}>
  {#if pending?.kind === 'continue'}<span class="spinner banner-spinner"></span>{/if}{continueLabel}
</button>
