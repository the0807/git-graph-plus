<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';

  // The staged-changes check shown next to a modal's buttons (amend, fixup /
  // squash / amend! marker commits): checking, none staged, or how many.
  interface Props {
    /** null while the host is still counting. */
    stagedCount: number | null;
    /** A neutral note shown instead of the count, when the modal's options
     *  make the staged changes irrelevant (e.g. amend --only). */
    note?: { icon: 'info' | 'edit'; text: string } | null;
  }

  let { stagedCount, note = null }: Props = $props();
</script>

<div
  class="modal-status"
  class:is-warning={!note && stagedCount === 0}
  class:is-success={!note && (stagedCount ?? 0) > 0}
>
  {#if note}
    <i class="codicon codicon-{note.icon}"></i>
    <span>{note.text}</span>
  {:else if stagedCount === null}
    <span class="spinner"></span>
    <span>{t('staged.checking')}</span>
  {:else if stagedCount === 0}
    <i class="codicon codicon-warning"></i>
    <span>{t('staged.none')}</span>
  {:else}
    <i class="codicon codicon-check modal-status-check"></i>
    <span>{t('staged.count', { count: String(stagedCount) })}</span>
  {/if}
</div>
