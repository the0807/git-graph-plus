<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';
  import { STATE_ICONS, type ShownState } from '../../lib/pipeline-format';

  // The state of a run, a job or a step. Drawn without circles: those are the
  // signature icon's, which can stand in the same row. An approval's
  // clock has one, as the graph doesn't tell it apart.

  interface Props {
    state: ShownState;
    /** The name is said elsewhere (the button around it). */
    decorative?: boolean;
  }

  let { state, decorative = false }: Props = $props();

  const name = $derived(t(`pipelines.state.${state}`));
</script>

<span class="pipeline-icon" role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : name} aria-hidden={decorative ? 'true' : undefined}>
  <i class="codicon codicon-{STATE_ICONS[state].icon} {state}" style:color={STATE_ICONS[state].color}></i>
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
  .canceled, .approval { font-size: 1.3rem; }

  .pending, .later { font-size: 0.9rem; }
</style>
