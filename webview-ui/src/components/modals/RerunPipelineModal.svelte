<script lang="ts">
  import type { PipelineForge, PipelineRun, RerunScope } from '../../../../src/pipelines/types';
  import { t } from '../../lib/i18n/index.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import Modal from '../common/Modal.svelte';
  import ModalWarning from '../common/ModalWarning.svelte';
  import PipelinePills from '../pipelines/PipelinePills.svelte';

  interface Props {
    run: PipelineRun;
    forge: PipelineForge;
    /** What can be run again, the default first. */
    scopes: RerunScope[];
    /** How many jobs failed, of how many. */
    failed: number;
    total: number;
    onClose: () => void;
    onConfirm: (scope: RerunScope) => void;
  }

  let { run, forge, scopes, failed, total, onClose, onConfirm }: Props = $props();

  // svelte-ignore state_referenced_locally
  let scope = $state(scopes[0]);
  // Colored by how much it can do, as the reset modes are.
  const options = $derived(scopes.map(value => (value === 'failed'
    ? { value, label: t('rerunPipeline.failed', { count: failed }), color: 'var(--action-green)' }
    : { value, label: forge === 'gitlab' ? t('rerunPipeline.new') : t('rerunPipeline.all', { count: total }), color: 'var(--action-orange)' })));
</script>

<Modal title={t('rerunPipeline.title')} {onClose}>
  <p class="modal-desc">{t('rerunPipeline.desc')}</p>
  <PipelinePills {run} />
  <div class="modal-form-group">
    <div class="modal-field-label" id="rerun-pipeline-scope-label">{t('rerunPipeline.scope')}</div>
    <ColorSelect labelledby="rerun-pipeline-scope-label" {options} value={scope} onChange={(v) => { scope = v; }} />
  </div>
  <div class="modal-footer">
    {#if scope === 'all' && run.refKind === 'tag'}
      <ModalWarning text={t('rerunPipeline.tagWarning', { tag: run.ref })} />
    {:else if scope === 'all' && forge === 'gitlab'}
      <ModalWarning icon="info" role="status" text={t('rerunPipeline.newNote', { ref: run.ref })} />
    {/if}
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" onclick={() => onConfirm(scope)}>{t('rerunPipeline.rerun')}</button>
    </div>
  </div>
</Modal>
