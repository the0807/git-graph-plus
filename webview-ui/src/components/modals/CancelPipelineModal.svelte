<script lang="ts">
  import type { PipelineRun } from '../../../../src/pipelines/types';
  import { t } from '../../lib/i18n/index.svelte';
  import Modal from '../common/Modal.svelte';
  import PipelinePills from '../pipelines/PipelinePills.svelte';

  interface Props {
    run: PipelineRun;
    onClose: () => void;
    onConfirm: () => void;
  }

  let { run, onClose, onConfirm }: Props = $props();
</script>

<Modal title={t('cancelPipeline.title')} {onClose}>
  <p class="modal-desc">{t('cancelPipeline.desc')}</p>
  <PipelinePills {run} />
  <div class="form-actions">
    <!-- "Cancel" would read as the action here. -->
    <button onclick={onClose}>{t('common.close')}</button>
    <button class="danger-btn" onclick={onConfirm}>{t('cancelPipeline.title')}</button>
  </div>
</Modal>
