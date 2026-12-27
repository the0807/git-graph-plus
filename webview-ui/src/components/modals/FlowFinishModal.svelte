<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import type { FlowConfig, FlowTopic } from '../../lib/types';
  import { flowFinishTitle } from '../../lib/flow-text';
  import { flowFinishSteps, type FlowFinishStep } from '../../lib/utils/flow-finish-steps';
  import { flowShortName } from '../../../../src/git/flow-name';

  interface Props {
    flowType: string;
    branchName: string;
    config: FlowConfig;
    topic: FlowTopic;
    onClose: () => void;
    onFinish: () => void;
  }

  let { flowType, branchName, config, topic, onClose, onFinish }: Props = $props();

  const steps = $derived(flowFinishSteps(config, topic, flowShortName(branchName, topic)));
  // Git Flow finishes locally; the workflows without releases are built
  // around pull or merge requests.
  const usesRequests = $derived(!config.topics.release);

  const ICONS: Record<FlowFinishStep['kind'], string> = {
    merge: 'codicon-git-merge',
    tag: 'codicon-tag',
    sync: 'codicon-git-merge',
    delete: 'codicon-trash',
    checkout: 'codicon-arrow-swap',
  };

  function stepHtml(step: FlowFinishStep): string {
    switch (step.kind) {
      case 'merge': return tHtml('flow.finish.step.merge', { name: branchName, target: step.target });
      case 'tag': return tHtml('flow.finish.step.tag', { tag: step.tag });
      case 'sync': return tHtml('flow.finish.step.sync', { target: step.target, child: step.child });
      case 'delete': return tHtml('flow.finish.step.delete', { name: branchName });
      case 'checkout': return tHtml('flow.finish.step.checkout', { target: step.target });
    }
  }
</script>

<Modal title={flowFinishTitle(flowType)} {onClose}>
  <p class="modal-desc">{t('flow.finish.confirm')}</p>

  <div class="modal-context-card">
    <span use:tooltip={ifCut(branchName)} class="modal-pill modal-pill--danger"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branchName}</span></span>
  </div>

  <div class="flow-steps">
    {#each steps as step, i}
      <div class="flow-step">
        <span class="flow-step-num">{i + 1}</span>
        <i class="codicon {ICONS[step.kind]}"></i>
        <span class="flow-step-content">{@html stepHtml(step)}</span>
      </div>
    {/each}
  </div>

  {#if usesRequests}
    <p class="modal-desc">{t('flow.finish.requestHint')}</p>
  {/if}

  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="danger-btn" onclick={onFinish}>
      {t('flow.finish.submit')}
    </button>
  </div>
</Modal>

<style>
  .flow-steps {
    background: var(--fill-soft);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
    padding: 0.4rem 0;
    margin: 1.2rem 0;
  }

  .modal-context-card {
    flex-wrap: wrap;
  }

  .flow-step {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0.6rem 1.2rem;
    font-size: inherit;
    color: var(--text-primary);
  }

  .flow-step-num {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 1.8rem;
    height: 1.8rem;
    border-radius: 50%;
    background: var(--fill-strong);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .flow-step i {
    color: var(--text-secondary);
    font-size: inherit;
    flex-shrink: 0;
  }

  .flow-step-content {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex: 1;
    flex-wrap: wrap;
    min-width: 0;
  }

  .modal-context-card :global(.modal-pill),
  .flow-step :global(.modal-pill) {
    max-width: 100%;
    flex-shrink: 0;
  }
</style>
