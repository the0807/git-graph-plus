<script lang="ts">
  import { onMount } from 'svelte';
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import type { FlowInitOptions, FlowWorkflow } from '../../lib/types';
  import { flowInitNamesError } from '../../lib/utils/flow-init-names';
  import { FLOW_WORKFLOWS } from '../../../../src/git/flow-workflows';
  import ChoiceCards, { type ChoiceCard } from '../common/ChoiceCards.svelte';
  import ModalWarning from '../common/ModalWarning.svelte';

  interface Props {
    onClose: () => void;
    onInit: (options: FlowInitOptions) => void;
  }

  let { onClose, onInit }: Props = $props();

  const card = (value: FlowWorkflow, icon: string): ChoiceCard<FlowWorkflow> => ({
    value,
    icon,
    title: FLOW_WORKFLOWS[value].title,
    detail: FLOW_WORKFLOWS[value].branches.map(b => b.name).join(', '),
  });
  const WORKFLOW_CARDS = [
    card('classic', 'codicon-git-merge'),
    card('github', 'codicon-github'),
    card('gitlab', 'codicon-server-environment'),
  ];
  const presetNames = (of: FlowWorkflow): FlowInitOptions['branches'] =>
    Object.fromEntries(FLOW_WORKFLOWS[of].branches.map(b => [b.role, b.name]));

  let workflow = $state<FlowWorkflow>('classic');
  let branches = $state(presetNames('classic'));
  let prefixes = $state({ feature: 'feature/', release: 'release/', hotfix: 'hotfix/' });
  let versionTagPrefix = $state('');
  let firstInput: HTMLInputElement | undefined = $state();

  onMount(() => { firstInput?.focus(); });

  const spec = $derived(FLOW_WORKFLOWS[workflow]);
  // Only what the workflow has: a prefix typed for another one isn't sent.
  const names: FlowInitOptions = $derived({
    workflow,
    branches: Object.fromEntries(spec.branches.map(({ role }) => [role, (branches[role] ?? '').trim()])),
    prefixes: Object.fromEntries(spec.types.map(type => [type, prefixes[type].trim()])),
    versionTagPrefix: spec.tags ? versionTagPrefix.trim() : '',
  });
  const nameError = $derived(flowInitNamesError(names));
  const canInit = $derived(Object.values(names.branches).every(Boolean) && !nameError);

  function pickWorkflow(value: FlowWorkflow) {
    workflow = value;
    branches = presetNames(value);
  }

  function handleSubmit() {
    if (canInit) onInit(names);
  }

  // Enter in any field submits, as in the other modals that take names.
  function onFieldKeydown(e: KeyboardEvent) {
    if (isSubmitEnter(e)) handleSubmit();
  }
</script>

<Modal title={t('flow.init.title')} {onClose}>
  <p class="modal-desc">{t('flow.init.desc')}</p>

  <div class="modal-form-group">
    <span class="modal-field-label" id="flow-workflow">{t('flow.init.workflow')}</span>
    <ChoiceCards options={WORKFLOW_CARDS} value={workflow} onChange={pickWorkflow} labelledby="flow-workflow" />
  </div>

  {#each spec.branches as { role }, i (role)}
    <div class="modal-form-group">
      <label class="modal-field-label" for="flow-{role}">{t(`flow.init.${role}Branch`)}</label>
      {#if i === 0}
        <input id="flow-{role}" class="modal-input" onkeydown={onFieldKeydown} bind:this={firstInput} bind:value={branches[role]} />
      {:else}
        <input id="flow-{role}" class="modal-input" onkeydown={onFieldKeydown} bind:value={branches[role]} />
      {/if}
    </div>
  {/each}

  <div class="flow-separator"></div>

  {#each spec.types as type (type)}
    <div class="modal-form-group">
      <label class="modal-field-label" for="flow-{type}">{t(`flow.init.${type}Prefix`)}</label>
      <input id="flow-{type}" class="modal-input" onkeydown={onFieldKeydown} bind:value={prefixes[type]} />
    </div>
  {/each}
  {#if spec.tags}
    <div class="modal-form-group">
      <label class="modal-field-label" for="flow-versiontag">{t('flow.init.versionTagPrefix')}</label>
      <input id="flow-versiontag" class="modal-input" onkeydown={onFieldKeydown} bind:value={versionTagPrefix} />
    </div>
  {/if}

  {#if nameError}
    <ModalWarning text={nameError} />
  {/if}

  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" onclick={handleSubmit} disabled={!canInit}>
      {t('flow.init.submit')}
    </button>
  </div>
</Modal>

<style>
  .flow-separator {
    border-top: 1px solid var(--border-color);
    margin: 12px 0;
  }
</style>
