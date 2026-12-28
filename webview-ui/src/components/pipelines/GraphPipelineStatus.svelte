<script lang="ts">
  import { onDestroy } from 'svelte';
  import { samePoint } from '../../lib/actions/tooltip';
  import { arrivalFade } from '../../lib/arrival-fade';
  import { t } from '../../lib/i18n/index.svelte';
  import { PIPELINE_CARD_ID, pipelineHover } from '../../lib/stores/pipeline-hover.svelte';
  import { pipelineStore } from '../../lib/stores/pipelines.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import PipelineIcon from './PipelineIcon.svelte';

  // The icon of a commit's pipelines in its graph row. Its hover card is
  // drawn once for the graph (PipelineHoverCard).

  interface Props {
    hash: string;
    /** ISO 8601. */
    committedAt: string;
    /** Whether the row is the graph's tab stop: then the icon is too. */
    tabStop: boolean;
  }

  let { hash, committedAt, tabStop }: Props = $props();

  const state = $derived(uiStore.showPipelineStatus && pipelineStore.covers(committedAt) ? pipelineStore.stateOf(hash) : null);

  // The list of runs goes back only so far: ask for the rest as rows show up.
  const searched = $derived(uiStore.showPipelineStatus ? pipelineStore.searches(hash) : null);
  $effect(() => {
    void pipelineStore.commits.round;
    if (searched !== null) return pipelineStore.commits.want(searched, hash);
  });

  const hide = () => pipelineHover.hide(hash);
  onDestroy(hide);

  // As with a tooltip: when the menu closes over a mouse that didn't move, the
  // browser says that the mouse came in.
  let menuAt: [number, number] | null = null;
  function enter(e: MouseEvent & { currentTarget: Element }) {
    if (menuAt && samePoint(menuAt, e)) return;
    menuAt = null;
    pipelineHover.show(hash, e.currentTarget);
  }

  function open(e: MouseEvent) {
    // Those pick commits: they are the row's.
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.stopPropagation();
    pipelineStore.open(hash);
  }

  function onkeydown(e: KeyboardEvent) {
    // The row would select the commit too.
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  }
</script>

{#if state}
  <button
    class="pipeline-status"
    in:arrivalFade
    aria-label={t('pipelines.iconLabel', { state: t(`pipelines.state.${state}`) })}
    aria-describedby={pipelineHover.at?.hash === hash ? PIPELINE_CARD_ID : undefined}
    tabindex={tabStop ? 0 : -1}
    onclick={open}
    {onkeydown}
    oncontextmenu={(e) => { menuAt = [e.clientX, e.clientY]; }}
    onmouseenter={enter}
    onmouseleave={hide}
    onfocus={(e) => pipelineHover.show(hash, e.currentTarget)}
    onblur={hide}
  >
    <PipelineIcon {state} decorative />
  </button>
{/if}

<style>
  .pipeline-status {
    display: flex;
    flex-shrink: 0;
    margin-left: auto;
    padding: 0.2rem;
    background: transparent;
  }

  /* Faded with its row's text. */
  :global(:is(.commit-row, .meta-row).other-branch) .pipeline-status { opacity: 0.6; }
  :global(.commit-row.unreachable) .pipeline-status { opacity: 0.45; }
</style>
