<script lang="ts">
  import type { PipelineRun } from '../../../../src/pipelines/types';
  import { tooltip } from '../../lib/actions/tooltip';

  // The run a modal is about: its name, and what it ran for.

  let { run }: { run: PipelineRun } = $props();

  const name = $derived(run.name ? `${run.name} #${run.number}` : `#${run.number}`);
  const ICONS = { branch: 'git-branch', tag: 'tag', request: 'git-pull-request' } as const;
</script>

<div class="modal-context-card">
  <span use:tooltip={name} class="modal-pill modal-pill--source"><i class="codicon codicon-play-circle"></i><span class="modal-pill-text">{name}</span></span>
  {#if run.ref}
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={run.ref} class="modal-pill {run.refKind === 'tag' ? 'modal-pill--tag' : 'modal-pill--target'}"><i class="codicon codicon-{ICONS[run.refKind]}"></i><span class="modal-pill-text">{run.ref}</span></span>
  {/if}
</div>
