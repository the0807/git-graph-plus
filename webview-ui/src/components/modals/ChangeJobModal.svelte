<script lang="ts">
  import type { JobAction, PipelineForge, PipelineJob, PipelineRun } from '../../../../src/pipelines/types';
  import { t } from '../../lib/i18n/index.svelte';
  import Modal from '../common/Modal.svelte';
  import ModalWarning from '../common/ModalWarning.svelte';
  import PipelinePills from '../pipelines/PipelinePills.svelte';

  interface Props {
    run: PipelineRun;
    forge: PipelineForge;
    job: Pick<PipelineJob, 'id' | 'name'>;
    action: JobAction;
    onClose: () => void;
    onConfirm: () => void;
  }

  let { run, forge, job, action, onClose, onConfirm }: Props = $props();

  const desc = $derived(action !== 'rerun' ? t(`${action}Job.desc`) : forge === 'github' ? t('rerunJob.descDependents') : t('rerunJob.desc'));
</script>

<Modal title={t(`${action}Job.title`)} {onClose}>
  <p class="modal-desc">{desc}</p>
  <PipelinePills {run} {job} />
  <div class="modal-footer">
    {#if action === 'rerun' && run.refKind === 'tag'}
      <ModalWarning text={t('rerunJob.tagWarning', { tag: run.ref })} />
    {/if}
    <div class="form-actions">
      {#if action === 'cancel'}
        <!-- "Cancel" would read as the action here. -->
        <button onclick={onClose}>{t('common.close')}</button>
        <button class="danger-btn" onclick={onConfirm}>{t('cancelJob.title')}</button>
      {:else}
        <button onclick={onClose}>{t('common.cancel')}</button>
        <button class="primary" onclick={onConfirm}>{t(action === 'start' ? 'startJob.start' : 'rerunPipeline.rerun')}</button>
      {/if}
    </div>
  </div>
</Modal>
