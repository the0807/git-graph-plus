<script lang="ts">
  import { onMount } from 'svelte';
  import { shortRefName } from '../../../../src/git/ref-names';
  import type { UndoPlan } from '../../../../src/git/types';
  import { tooltip } from '../../lib/actions/tooltip';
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

  onMount(() => {
    const req = requestFromHost('undoPlanData', requestId => ({ type: 'getUndoPlan', payload: { requestId } }), UNDO_PLAN_TIMEOUT_MS);
    req.promise.then(answer => { plan = answer.plan ?? 'failed'; }, () => { plan = 'failed'; });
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

<Modal title={t('undo.title')} {onClose} wide fillBody>
  <!-- Only this scrolls: the buttons stay in view below a long list. -->
  <div class="undo-content">
    {#if plan === null}
      <p class="modal-desc undo-loading"><span class="spinner"></span>{t('common.loading')}</p>
    {:else if plan === 'failed'}
      <p class="modal-desc">{t('undo.unavailable')}</p>
    {:else if plan.kind === 'none'}
      {#if plan.reason === 'unsupported'}
        <p class="modal-desc">{t('undo.unsupported')}</p>
        <div class="modal-field-label">{t('undo.lastAction')}</div>
        <p class="undo-message">{plan.message}</p>
      {:else}
        <p class="modal-desc">{plan.reason === 'busy' ? t('undo.busy') : t('undo.empty')}</p>
      {/if}
    {:else}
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
          <span class="modal-pill modal-pill--source" use:tooltip={branch}><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branch}</span></span>
          <i class="codicon codicon-arrow-right modal-arrow"></i>
          <span class="modal-pill modal-pill--target" use:tooltip={plan.to}><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{shortHash(plan.to)}</span></span>
        {/if}
      </div>
      {#if plan.kind === 'reset'}
        <CommitRangeList range={{ kind: 'between', from: plan.to, to: plan.from }} label={t('undo.leaving')} />
        <CommitRangeList range={{ kind: 'between', from: plan.from, to: plan.to }} label={t('undo.returning')} />
        {#if plan.action === 'reset' && plan.mode === 'keep'}
          <ModalWarning icon="info" role="status" text={t('undo.hardResetNote')} />
        {/if}
        {#if plan.pushedTo}
          <ModalWarning text={t('undo.pushedWarning', { upstream: shortRefName(plan.pushedTo) })} />
        {/if}
      {/if}
    {/if}
  </div>
  <div class="form-actions">
    {#if plan === null || (plan !== 'failed' && plan.kind !== 'none')}
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" disabled={plan === null} onclick={() => { if (plan && plan !== 'failed') onUndo(plan); }}>{t('undo.undoBtn')}</button>
    {:else}
      <button onclick={onClose}>{t('common.close')}</button>
    {/if}
  </div>
</Modal>

<style>
  .undo-content {
    flex-shrink: 1;
    min-height: 0;
    overflow-y: auto;
  }
  /* The gap above the buttons is theirs. */
  .undo-content > :global(:last-child) {
    margin-bottom: 0;
  }
  .undo-loading {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .undo-message {
    margin: 0 0 14px;
    padding: 6px 10px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
    font-family: var(--vscode-editor-font-family, monospace);
    overflow-wrap: anywhere;
  }
</style>
