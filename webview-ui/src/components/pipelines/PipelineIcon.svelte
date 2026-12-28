<script lang="ts">
  import type { PipelineState } from '../../../../src/pipelines/types';
  import { t } from '../../lib/i18n/index.svelte';

  // The state of a run, a job or a step. Drawn without circles: those are the
  // signature icon's, which can stand in the same row.

  interface Props {
    state: PipelineState;
    /** The name is said elsewhere (the button around it). */
    decorative?: boolean;
  }

  let { state, decorative = false }: Props = $props();

  const ICONS = {
    passed: 'check',
    failed: 'close',
    running: 'loading codicon-modifier-spin',
    pending: 'circle-filled',
    canceled: 'circle-slash',
  } as const;
  const name = $derived(t(`pipelines.state.${state}`));
</script>

<span class="pipeline-icon" role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : name} aria-hidden={decorative ? 'true' : undefined}>
  <i class="codicon codicon-{ICONS[state]} {state}"></i>
</span>

<style>
  /* One width for all, so what follows lines up. */
  .pipeline-icon {
    display: inline-flex;
    justify-content: center;
    align-items: center;
    width: 1.6rem;
    flex-shrink: 0;
  }

  .codicon { font-size: 1.4rem; }

  .passed, .failed { -webkit-text-stroke: 0.4px currentColor; }

  /* A whole circle fills more of its box. As large as the signature icon,
     which can stand in the same row. */
  .canceled { font-size: 1.3rem; }

  .pending { font-size: 0.9rem; }

  .passed { color: var(--status-success); }
  .failed { color: var(--status-danger); }
  .running { color: var(--status-warning); }
  .pending, .canceled { color: var(--text-secondary); }
</style>
