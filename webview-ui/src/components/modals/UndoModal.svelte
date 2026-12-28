<script lang="ts">
  import { onMount } from 'svelte';
  import { shortRefName } from '../../../../src/git/ref-names';
  import type { Commit, UndoPlan } from '../../../../src/git/types';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { requestFromHost } from '../../lib/utils/host-request';
  import CommitRangeList from '../common/CommitRangeList.svelte';
  import Modal from '../common/Modal.svelte';
  import ModalWarning from '../common/ModalWarning.svelte';

  const UNDO_PLAN_TIMEOUT_MS = 30_000;

  interface Props {
    onClose: () => void;
    onUndo: (plan: UndoPlan) => void;
  }
  let { onClose, onUndo }: Props = $props();

  // Raw: the plan goes back to the host as it came, and a proxy can't be posted.
  let plan = $state.raw<UndoPlan | 'failed' | null>(null);
  /** The lists of commits still to come. With them the modal is shown in one
   *  step, or it would grow for each one's loading sign and shrink again. */
  let listsLeft = $state(0);
  const ready = $derived(plan !== null && listsLeft === 0);
  /** Whether one of them has commits: a list takes the wide size. */
  let listed = $state(false);
  const listLoaded = (commits: Commit[] | null) => {
    listsLeft--;
    if (commits?.length) listed = true;
  };

  onMount(() => {
    const req = requestFromHost('undoPlanData', requestId => ({ type: 'getUndoPlan', payload: { requestId } }), UNDO_PLAN_TIMEOUT_MS);
    req.promise.then(answer => {
      plan = answer.plan ?? 'failed';
      if (plan !== 'failed' && plan.kind === 'reset') listsLeft = 2;
    }, () => { plan = 'failed'; });
    return req.cancel;
  });

  /** What happens to the files, which depends on what is undone. */
  function effect(p: Extract<UndoPlan, { kind: 'reset' }>): string {
    if (p.mode === 'mixed') return t('undo.effectMixed');
    if (p.action === 'commit') return t('undo.effectCommit');
    if (p.action === 'amend') return t('undo.effectAmend');
    return t('undo.effectKeep');
  }
</script>

<Modal title={t('undo.title')} {onClose} wide={listed}>
  {#if !ready}
    <p class="modal-desc undo-loading motion-wait"><span class="spinner"></span>{t('common.loading')}</p>
  {/if}
  {#if plan === null}
    <!-- Only the loading sign above. -->
  {:else if plan === 'failed'}
    <p class="modal-desc motion-content">{t('undo.unavailable')}</p>
  {:else if plan.kind === 'none'}
    {#if plan.reason === 'unsupported'}
      <p class="modal-desc motion-content">{t('undo.unsupported')}</p>
      <div class="modal-field-label motion-content">{t('undo.lastAction')}</div>
      <p class="undo-message motion-content">{plan.message}</p>
    {:else}
      <p class="modal-desc motion-content">{plan.reason === 'busy' ? t('undo.busy') : t('undo.empty')}</p>
    {/if}
  {:else}
    <div class="undo-plan motion-content" hidden={!ready}>
      <p class="modal-desc">{plan.kind === 'checkout' ? t('undo.effectCheckout') : effect(plan)}</p>
      <div class="modal-field-label">{t('undo.lastAction')}</div>
      <p class="undo-message">{plan.message}</p>
      <div class="modal-context-card">
        {#if plan.kind === 'checkout'}
          <span class="modal-pill modal-pill--source" use:tooltip={plan.from}><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">HEAD</span></span>
          <i class="codicon codicon-arrow-right modal-arrow"></i>
          <span class="modal-pill modal-pill--target" use:tooltip={plan.to}>
            <i class="codicon codicon-{plan.detached ? 'git-commit' : 'git-branch'}"></i><span class="modal-pill-text">{plan.detached ? shortHash(plan.to) : plan.to}</span>
          </span>
        {:else}
          {@const branch = plan.branch ?? 'HEAD'}
          <span class="modal-pill modal-pill--source" use:tooltip={ifCut(branch)}><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branch}</span></span>
          <i class="codicon codicon-arrow-right modal-arrow"></i>
          <span class="modal-pill modal-pill--target" use:tooltip={plan.to}><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{shortHash(plan.to)}</span></span>
        {/if}
      </div>
      {#if plan.kind === 'reset'}
        <CommitRangeList range={{ kind: 'between', from: plan.to, to: plan.from }} label={t('undo.leaving')} onLoad={listLoaded} />
        <CommitRangeList range={{ kind: 'between', from: plan.from, to: plan.to }} label={t('undo.returning')} onLoad={listLoaded} />
      {/if}
    </div>
  {/if}
  <div class="modal-footer">
    {#if ready && plan !== null && plan !== 'failed' && plan.kind === 'reset'}
      {#if plan.action === 'reset' && plan.mode === 'keep'}
        <ModalWarning icon="info" role="status" text={t('undo.hardResetNote')} />
      {/if}
      {#if plan.pushedTo}
        <ModalWarning text={t('undo.pushedWarning', { upstream: shortRefName(plan.pushedTo) })} />
      {/if}
    {/if}
    <div class="form-actions">
      {#if plan === null || (plan !== 'failed' && plan.kind !== 'none')}
        <button onclick={onClose}>{t('common.cancel')}</button>
        <button class="primary" disabled={!ready} onclick={() => { if (plan && plan !== 'failed') onUndo(plan); }}>{t('undo.undoBtn')}</button>
      {:else}
        <button onclick={onClose}>{t('common.close')}</button>
      {/if}
    </div>
  </div>
</Modal>

<style>
  /* The gap above the buttons is their own (Modal.svelte). */
  .undo-plan > :global(:last-child) {
    margin-bottom: 0;
  }
  .undo-loading {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .undo-message {
    margin: 0 0 1.4rem;
    padding: 0.6rem 1rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
    font-family: var(--vscode-editor-font-family, monospace);
    overflow-wrap: anywhere;
  }
</style>
