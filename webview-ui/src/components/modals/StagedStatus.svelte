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
  const checking = $derived(!note && stagedCount === null);
</script>

<!-- Another element for the result, or it would go on with the motion of the wait. -->
<!-- One that stays, or a screen reader would not tell of the result. -->
<div class="status" role="status">
{#key checking}
  <div
    class={['modal-status', checking ? 'motion-wait' : 'motion-content']}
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
{/key}
</div>

<style>
  /* Not a box of its own between the row and what is in it. */
  .status { display: contents; }
</style>
