<script lang="ts">
  import { onMount } from 'svelte';
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { remoteOptions } from '../../lib/remote-address';
  import type { FlowInitOptions, FlowWorkflow } from '../../lib/types';
  import { flowInitBranches, flowInitNamesError, flowInitStartPoint } from '../../lib/utils/flow-init-names';
  import { FLOW_WORKFLOW_NAMES, FLOW_WORKFLOWS, KNOWN_FLOW_TYPES, type KnownFlowType } from '../../../../src/git/flow-workflows';
  import ChoiceCards, { type ChoiceCard } from '../common/ChoiceCards.svelte';
  import gitLogo from '../../../../node_modules/material-icon-theme/icons/git.svg?inline';
  import gitlabLogo from '../../../../node_modules/material-icon-theme/icons/gitlab.svg?inline';
  import ModalWarning from '../common/ModalWarning.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { flowStore } from '../../lib/stores/flow.svelte';

  interface Props {
    onClose: () => void;
    onInit: (options: FlowInitOptions) => void;
  }

  let { onClose, onInit }: Props = $props();

  const card = (value: FlowWorkflow, icon: ChoiceCard<FlowWorkflow>['icon']): ChoiceCard<FlowWorkflow> => ({
    value,
    icon,
    title: FLOW_WORKFLOWS[value].title,
  });
  const WORKFLOW_ICONS: Record<FlowWorkflow, ChoiceCard<FlowWorkflow>['icon']> = {
    classic: { src: gitLogo },
    github: 'codicon-github',
    gitlab: { src: gitlabLogo },
  };
  const WORKFLOW_CARDS = FLOW_WORKFLOW_NAMES.map(name => card(name, WORKFLOW_ICONS[name]));

  let workflow = $state<FlowWorkflow>('classic');
  let branches = $state(flowInitBranches('classic'));
  let prefixes = $state(Object.fromEntries(KNOWN_FLOW_TYPES.map(type => [type, `${type}/`])) as Record<KnownFlowType, string>);
  let versionTagPrefix = $state('');
  const remoteNames = $derived(branchStore.remotes.map(r => r.name));
  // Null until picked: the list and git-flow's config may arrive after the modal opened.
  let pickedRemote = $state<string | null>(null);
  const remote = $derived([pickedRemote, flowStore.status?.remote].find(r => r && remoteNames.includes(r))
    ?? branchStore.currentRemote ?? undefined);
  let firstInput: HTMLInputElement | undefined = $state();

  onMount(() => { firstInput?.focus(); });

  const spec = $derived(FLOW_WORKFLOWS[workflow]);
  // Only what the workflow has: a prefix typed for another one isn't sent.
  const names: FlowInitOptions = $derived({
    workflow,
    branches: Object.fromEntries(spec.branches.map(({ role }) => [role, (branches[role] ?? '').trim()])),
    prefixes: Object.fromEntries(spec.types.map(type => [type, prefixes[type].trim()])),
    versionTagPrefix: spec.tags ? versionTagPrefix.trim() : '',
    remote,
  });
  const nameError = $derived(flowInitNamesError(names));
  const canInit = $derived(Object.values(names.branches).every(Boolean) && !nameError);

  function pickWorkflow(value: FlowWorkflow) {
    workflow = value;
    branches = flowInitBranches(value);
  }

  function handleSubmit() {
    if (canInit) onInit(names);
  }

  // Enter in any field submits, as in the other modals that take names.
  function onFieldKeydown(e: KeyboardEvent) {
    if (isSubmitEnter(e)) handleSubmit();
  }
</script>

<Modal title={t('flow.initialize')} {onClose}>
  <div class="modal-form-group">
    <ChoiceCards options={WORKFLOW_CARDS} value={workflow} onChange={pickWorkflow} ariaLabel={t('flow.group')} />
  </div>
  <p class="modal-desc">{t(`flow.init.desc.${workflow}`)}</p>

  {#if remote && remoteNames.length > 1}
    <div class="modal-form-group">
      <div class="modal-field-label" id="flow-init-remote-label">{t('flow.init.remote')}</div>
      <ColorSelect labelledby="flow-init-remote-label"
        options={remoteOptions(remoteNames)}
        value={remote}
        onChange={(v) => { pickedRemote = v; }}
        showDot={false}
      />
    </div>
  {/if}

  <div class="flow-fields" role="group" aria-labelledby="flow-branches">
    <span class="flow-fields-title" id="flow-branches">{t('flow.init.branches')}</span>
    {#each spec.branches as { role }, i (role)}
      {@const startPoint = flowInitStartPoint(names, role)}
      <div>
        <label class="modal-field-label" for="flow-{role}">{t(`flow.init.${role}`)}</label>
        {#if i === 0}
          <input id="flow-{role}" class="modal-input" aria-describedby={startPoint ? `flow-${role}-new` : undefined} onkeydown={onFieldKeydown} bind:this={firstInput} bind:value={branches[role]} />
        {:else}
          <input id="flow-{role}" class="modal-input" aria-describedby={startPoint ? `flow-${role}-new` : undefined} onkeydown={onFieldKeydown} bind:value={branches[role]} />
        {/if}
        {#if startPoint}
          <span class="flow-new" id="flow-{role}-new">{t('flow.init.creates', { from: startPoint })}</span>
        {/if}
      </div>
    {/each}
  </div>

  <div class="flow-fields" role="group" aria-labelledby="flow-prefixes">
    <span class="flow-fields-title" id="flow-prefixes">{t('flow.init.prefixes')}</span>
    {#each spec.types as type (type)}
      <div>
        <label class="modal-field-label" for="flow-{type}">{t(`flow.init.${type}`)}</label>
        <input id="flow-{type}" class="modal-input" onkeydown={onFieldKeydown} bind:value={prefixes[type]} />
      </div>
    {/each}
    {#if spec.tags}
      <div>
        <label class="modal-field-label" for="flow-versiontag">{t('flow.init.versionTag')}</label>
        <input id="flow-versiontag" class="modal-input" placeholder={t('flow.init.versionTagExample')} onkeydown={onFieldKeydown} bind:value={versionTagPrefix} />
      </div>
    {/if}
  </div>

  <div class="modal-footer">
    {#if nameError}
      <ModalWarning text={nameError} />
    {/if}

    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" onclick={handleSubmit} disabled={!canInit}>
        {t('flow.init.submit')}
      </button>
    </div>
  </div>
</Modal>

<style>
  /* Side by side while they fit: the defaults are mostly kept. */
  .flow-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: 0.8rem;
    margin-bottom: 1.4rem;
  }

  .flow-fields-title {
    grid-column: 1 / -1;
    font-weight: 600;
  }

  .flow-new {
    display: block;
    margin-top: 0.3rem;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
</style>
