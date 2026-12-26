<script lang="ts">
  import { modalStore } from '../../../lib/stores/modals.svelte';
  import { pipelineStore } from '../../../lib/stores/pipelines.svelte';
  import CancelPipelineModal from '../CancelPipelineModal.svelte';
  import ChangeJobModal from '../ChangeJobModal.svelte';
  import RerunPipelineModal from '../RerunPipelineModal.svelte';

  // CI pipelines.
</script>

{#if modalStore.rerunPipeline.show}
  {@const { remote, ...props } = modalStore.rerunPipeline.target}
  <RerunPipelineModal
    {...props}
    onClose={() => { modalStore.closeRerunPipeline(); }}
    onConfirm={(scope) => {
      pipelineStore.change({ type: 'rerunPipeline', payload: { remote, runId: props.run.id, scope } });
      modalStore.closeRerunPipeline();
    }}
  />
{/if}

{#if modalStore.cancelPipeline.show}
  {@const { remote, run } = modalStore.cancelPipeline.target}
  <CancelPipelineModal
    {run}
    onClose={() => { modalStore.closeCancelPipeline(); }}
    onConfirm={() => {
      pipelineStore.change({ type: 'cancelPipeline', payload: { remote, runId: run.id } });
      modalStore.closeCancelPipeline();
    }}
  />
{/if}

{#if modalStore.changeJob.show}
  {@const { remote, ...props } = modalStore.changeJob.target}
  <ChangeJobModal
    {...props}
    onClose={() => { modalStore.closeChangeJob(); }}
    onConfirm={() => {
      pipelineStore.change({ type: 'changeJob', payload: { remote, runId: props.run.id, jobId: props.job.id, action: props.action } });
      modalStore.closeChangeJob();
    }}
  />
{/if}
