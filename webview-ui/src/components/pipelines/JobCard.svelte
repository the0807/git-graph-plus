<script lang="ts">
  import { untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { foldSlide } from '../../lib/fold-slide';
  import { t } from '../../lib/i18n/index.svelte';
  import { cardName, parallelRows, startsFolded, stateOf, type Card, type CardJob } from '../../lib/pipeline-layout';
  import JobRow, { type RowActions } from './JobRow.svelte';
  import PipelineIcon from './PipelineIcon.svelte';

  // One job of a run, or several that belong together, in the diagram.

  interface Props extends RowActions {
    card: Card;
    /** The names of the cards it waits for. */
    needs: readonly string[];
    /** The id of the listed job whose log is shown. */
    shown: string | null;
    /** Nothing to do with the card under the mouse. */
    far: boolean;
    onHover: (over: boolean) => void;
    /** Whether a job goes with the one under the mouse, or the one shown; null
     *  with none to go with. */
    isRelated: ((row: CardJob) => boolean) | null;
    /** The others step back. */
    dims: boolean;
    onHoverJob: (row: CardJob | null) => void;
  }

  let { card, needs, shown, far, onHover, isRelated, dims, onHoverJob, ...actions }: Props = $props();

  const isShown = ({ job }: CardJob) => job !== null && job.id === shown;
  const hasShown = $derived(card.jobs.some(isShown));
  const single = $derived(card.kind === 'job');
  const rows = $derived(card.kind === 'stage' ? parallelRows(card.jobs) : card.jobs);

  // It doesn't fold by itself as its last job passes: somebody may be looking.
  const quiet = untrack(() => startsFolded(card));
  /** What the user made of it. */
  let chosen = $state<boolean | null>(null);
  const open = $derived(chosen ?? (!(quiet && startsFolded(card)) || hasShown));
  const unfolded = new SvelteSet<string>();

  // What opened for the job shown stays so once its log is closed.
  $effect(() => {
    if (!hasShown) return;
    untrack(() => {
      chosen ??= true;
      for (const row of rows) if ('jobs' in row && row.jobs.some(isShown)) unfolded.add(row.key);
    });
  });

  const title = $derived(cardName(card));
</script>

{#snippet jobRow(row: CardJob)}
  <JobRow {row} selected={isShown(row)} related={isRelated?.(row) ?? false} dimmed={dims && !isRelated?.(row)} onHover={onHoverJob} {...actions} />
{/snippet}

<div
  class="job-card"
  class:single
  class:later={card.later}
  class:skipped={card.skipped}
  class:picked={hasShown}
  class:far
  data-card={card.id}
  role="group"
  aria-label={needs.length > 0 ? `${title}. ${t('pipelines.needs', { names: needs.join(', ') })}` : title}
  onmouseenter={() => onHover(true)}
  onmouseleave={() => onHover(false)}
>
  {#if single}
    {@render jobRow(card.jobs[0])}
  {:else}
    {#if card.title !== null}
      <button class="card-head" data-nav tabindex="-1" aria-expanded={open} onclick={() => { chosen = !open; }}>
        <span class="icon" use:fadeOnChange={card.state}><PipelineIcon state={card.state} /></span>
        <span class="name truncate" use:tooltip={ifCut(title)}>{title}</span>
        {#if card.count.total > 0}
          <span class="count-pill">{card.count.passed}/{card.count.total}</span>
        {/if}
        <i class="codicon codicon-chevron-right motion-chevron" class:open></i>
      </button>
    {/if}
    {#if open || card.title === null}
      <div class="card-jobs" class:untitled={card.title === null} transition:foldSlide>
        {#each rows as row (row.key)}
          {#if 'jobs' in row}
            {@const own = unfolded.has(row.key) || row.jobs.some(isShown)}
            {@const related = !own && isRelated !== null && row.jobs.some(isRelated)}
            <button class="parallel" class:related class:dimmed={dims && !related && !own} data-nav tabindex="-1" aria-expanded={own} onclick={() => { if (!unfolded.delete(row.key)) unfolded.add(row.key); }}>
              <PipelineIcon state={stateOf(row.jobs).state} />
              <span class="name truncate" use:tooltip={ifCut(row.name)}>{row.name}</span>
              <span class="count-pill">{row.jobs.length}</span>
            </button>
            {#if own}<div class="parallel-jobs" transition:foldSlide>{#each row.jobs as job (job.key)}{@render jobRow(job)}{/each}</div>{/if}
          {:else}
            {@render jobRow(row)}
          {/if}
        {/each}
      </div>
    {/if}
  {/if}
</div>

<style>
  .job-card {
    --row-height: 3.6rem;
    --row-padding: 0 1rem 0 1.2rem;
    position: relative;
    /* Over the lines that pass behind it. */
    z-index: 1;
    background: linear-gradient(var(--fill-soft), var(--fill-soft)), var(--bg-primary);
    border: 1px solid var(--vscode-contrastBorder, var(--fill-strong));
    border-radius: var(--radius-box);
    transition: border-color var(--motion-hover);
  }

  /* Dims it: see-through, it would show the lines behind it across its text. */
  .job-card::after {
    content: '';
    position: absolute;
    inset: -1px;
    border-radius: inherit;
    background: var(--bg-primary);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-hover);
  }

  .skipped { background: var(--bg-primary); }
  .picked { border-color: var(--accent); }
  .far::after { opacity: 0.6; }

  .card-head, .parallel {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    width: 100%;
    height: var(--row-height);
    padding: var(--row-padding);
    background: transparent;
    color: inherit;
    text-align: left;
  }

  .card-head { border-radius: var(--radius-box); }
  .card-head .name { font-weight: 600; }
  :is(.later, .skipped) .card-head .name { color: var(--text-secondary); font-weight: 400; }
  .card-head > .codicon { font-size: 1.2rem; color: var(--text-secondary); }
  .icon { display: inline-flex; }
  .name { flex: 1; min-width: 0; }

  .card-jobs {
    --row-height: 2.8rem;
    --row-padding: 0 0.6rem 0 0.8rem;
    border-radius: var(--radius-small);
    padding: 0.4rem;
    border-top: 1px solid var(--vscode-contrastBorder, var(--fill-strong));
    font-size: var(--text-sm);
  }

  /* With no name there is nothing to head it with. */
  .untitled { border-top: 0; }

  .parallel { border-radius: var(--radius-small); font-size: inherit; }
  .parallel-jobs { border-radius: inherit; --row-padding: 0 0.6rem 0 2.4rem; }

  .parallel.related { background: var(--accent-soft); }
  .parallel.dimmed { opacity: 0.5; }
  :is(.card-head, .parallel):hover { background: var(--bg-hover); }
  :is(.card-head, .parallel):focus-visible { outline: 1px solid var(--accent); outline-offset: -1px; }
</style>
