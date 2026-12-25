<script lang="ts">
  import type { PipelineRun } from '../../../../src/pipelines/types';
  import RefBadge from '../common/RefBadge.svelte';

  // What a pipeline ran for: a tag, a branch or a merge request (`!12`), which
  // looks like a branch.

  let { run }: { run: Pick<PipelineRun, 'ref' | 'refKind'> } = $props();
</script>

{#if run.ref}
  <span class="pipeline-ref"><RefBadge ref={{ type: run.refKind === 'tag' ? 'tag' : 'branch', name: run.ref }} /></span>
{/if}

<style>
  .pipeline-ref {
    display: inline-flex;
    min-width: 0;
    font-size: 0.9em;
  }
</style>
