<script lang="ts">
  import type { PipelineRun } from '../../../../src/pipelines/types';
  import { REF_ICONS } from '../../lib/pipeline-format';
  import RefBadge from '../common/RefBadge.svelte';

  // What a pipeline ran for: a tag, a branch or a pull or merge request, which
  // looks like a branch but for its icon.

  let { run }: { run: Pick<PipelineRun, 'ref' | 'refKind'> } = $props();
</script>

{#if run.ref}
  <span class="pipeline-ref"><RefBadge ref={{ type: run.refKind === 'tag' ? 'tag' : 'branch', name: run.ref }} icon={REF_ICONS[run.refKind]} /></span>
{/if}

<style>
  .pipeline-ref {
    display: inline-flex;
    min-width: 0;
    font-size: 0.9em;
  }
</style>
