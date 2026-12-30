<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';
  import type { RebaseAutostash } from '../../lib/utils/rebase-autostash.svelte';
  import ModalWarning from './ModalWarning.svelte';

  interface Props {
    changes: RebaseAutostash;
  }

  let { changes }: Props = $props();
</script>

{#if changes.dirty}
  <div class="modal-form-group rebase-autostash">
    <label class="modal-checkbox">
      <input type="checkbox" bind:checked={changes.autostash} />
      <span>{t('rebase.autostash')}</span>
      <span class="modal-flag-badge">--autostash</span>
    </label>
  </div>
  <ModalWarning text={changes.autostash ? t('rebase.dirtyAutostash') : t('rebase.dirtyBlocked')} />
{/if}

<style>
  /* Same gap below what is above it as the context card leaves in other modals. */
  .rebase-autostash {
    margin-top: 1.4rem;
  }
</style>
