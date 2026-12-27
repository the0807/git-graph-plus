<script lang="ts">
  import type { PipelineJob, PipelineRun } from '../../../../src/pipelines/types';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { REF_ICONS } from '../../lib/pipeline-format';

  // The run a modal is about, or a job of it: its name, and what it ran for.

  let { run, job }: { run: PipelineRun; job?: Pick<PipelineJob, 'name'> } = $props();

  const name = $derived(job ? job.name : run.name ? `${run.name} #${run.number}` : `#${run.number}`);
</script>

<div class="modal-context-card">
  <span use:tooltip={ifCut(name)} class="modal-pill modal-pill--source"><i class="codicon codicon-play-circle"></i><span class="modal-pill-text">{name}</span></span>
  {#if run.ref}
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={ifCut(run.ref)} class="modal-pill {run.refKind === 'tag' ? 'modal-pill--tag' : 'modal-pill--target'}"><i class="codicon codicon-{REF_ICONS[run.refKind]}"></i><span class="modal-pill-text">{run.ref}</span></span>
  {/if}
</div>
