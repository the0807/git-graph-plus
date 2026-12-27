<script lang="ts">
  import { conflictOpLabel } from '../../lib/conflict-op-label';
  import { t } from '../../lib/i18n/index.svelte';
  import type { OperationType, PausableOperation } from '../../lib/types';
  import OperationActions from './OperationActions.svelte';
  import StatusBar from './StatusBar.svelte';

  // A rebase (or another operation) that stopped with nothing in conflict.

  interface Props {
    operation: PausableOperation;
    /** The continue or abort under way. */
    pending: { kind: 'continue' | 'abort' } | null;
    onContinue: (operation: OperationType) => void;
  }

  let { operation, pending, onContinue }: Props = $props();

  const hint = $derived(operation === 'rebase' ? t('rebase.pause.hint') : t('sequence.pause.hint'));
</script>

<StatusBar
  class="rebase-pause-banner"
  tone="purple"
  icon="debug-pause"
  title={operation === 'rebase' ? t('rebase.pause.title') : t('sequence.pause.title', { operation: conflictOpLabel(operation) })}
  detailText={hint}
>
  {#snippet detail()}{hint}{/snippet}
  {#snippet actions()}<OperationActions {operation} {pending} {onContinue} />{/snippet}
</StatusBar>
