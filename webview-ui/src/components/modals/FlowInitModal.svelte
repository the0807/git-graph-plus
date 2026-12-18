<script lang="ts">
  import { onMount } from 'svelte';
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { flowInitNamesError, type FlowInitNames } from '../../lib/utils/flow-init-names';
  import ModalWarning from '../common/ModalWarning.svelte';

  interface Props {
    onClose: () => void;
    onInit: (options: FlowInitNames) => void;
  }

  let { onClose, onInit }: Props = $props();

  let productionBranch = $state('main');
  let developBranch = $state('develop');
  let featurePrefix = $state('feature/');
  let releasePrefix = $state('release/');
  let hotfixPrefix = $state('hotfix/');
  let versionTagPrefix = $state('');
  let firstInput: HTMLInputElement | undefined = $state();

  onMount(() => { firstInput?.focus(); });

  const names = $derived({
    productionBranch: productionBranch.trim(),
    developBranch: developBranch.trim(),
    featurePrefix: featurePrefix.trim(),
    releasePrefix: releasePrefix.trim(),
    hotfixPrefix: hotfixPrefix.trim(),
    versionTagPrefix: versionTagPrefix.trim(),
  });
  const nameError = $derived(flowInitNamesError(names));
  const canInit = $derived(!!names.productionBranch && !!names.developBranch && !nameError);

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
    <label class="modal-field-label" for="flow-production">{t('flow.init.productionBranch')}</label>
    <input id="flow-production" class="modal-input" onkeydown={onFieldKeydown} bind:this={firstInput} bind:value={productionBranch} />
  </div>
  <div class="modal-form-group">
    <label class="modal-field-label" for="flow-develop">{t('flow.init.developBranch')}</label>
    <input id="flow-develop" class="modal-input" onkeydown={onFieldKeydown} bind:value={developBranch} />
  </div>

  <div class="flow-separator"></div>

  <div class="modal-form-group">
    <label class="modal-field-label" for="flow-feature">{t('flow.init.featurePrefix')}</label>
    <input id="flow-feature" class="modal-input" onkeydown={onFieldKeydown} bind:value={featurePrefix} />
  </div>
  <div class="modal-form-group">
    <label class="modal-field-label" for="flow-release">{t('flow.init.releasePrefix')}</label>
    <input id="flow-release" class="modal-input" onkeydown={onFieldKeydown} bind:value={releasePrefix} />
  </div>
  <div class="modal-form-group">
    <label class="modal-field-label" for="flow-hotfix">{t('flow.init.hotfixPrefix')}</label>
    <input id="flow-hotfix" class="modal-input" onkeydown={onFieldKeydown} bind:value={hotfixPrefix} />
  </div>
  <div class="modal-form-group">
    <label class="modal-field-label" for="flow-versiontag">{t('flow.init.versionTagPrefix')}</label>
    <input id="flow-versiontag" class="modal-input" onkeydown={onFieldKeydown} bind:value={versionTagPrefix} />
  </div>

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
