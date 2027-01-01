<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { menuItemForKey } from '../../lib/menu-keys';
  import type { PipelineJob } from '../../../../src/pipelines/types';
  import { cardName, findJob, type Card, type CardJob, type Diagram } from '../../lib/pipeline-layout';
  import { diagramLines, type CardBox } from '../../lib/pipeline-lines';
  import { rem, scaled, unscaled } from '../../lib/ui-scale.svelte';
  import { DiagramGlide, followCards } from '../../lib/utils/diagram-motion.svelte';
  import JobCard from './JobCard.svelte';
  import type { RowActions } from './JobRow.svelte';

  // A run's jobs as cards, in columns of what runs after what. The lines are
  // drawn from where the cards are on the page, whatever is in them.

  interface Props extends RowActions {
    diagram: Diagram;
    /** The job shown. */
    shown: { id: string; name: string } | null;
  }

  let { diagram, shown, ...actions }: Props = $props();

  /** As drawn, in pixels: how wide cards can be, and the room between them. */
  const CARD = { min: 180, max: 240, scrolled: 220 } as const;
  const GAP = { min: 40, max: 56, noLines: 28 } as const;
  const PADDING = 24;

  let canvas: HTMLElement | undefined = $state();
  let graph: HTMLElement | undefined = $state();
  let width = $state(0);
  let boxes = $state.raw<CardBox[]>([]);
  let edges = $state.raw({ left: false, right: false });
  let entered = $state<string | null>(null);
  let overJob = $state.raw<CardJob | null>(null);

  const columns = $derived(diagram.columns);
  const cards = $derived(new Map(columns.flat().map(card => [card.id, card])));
  /** The card under the mouse: it can go away from there, as the lines come. */
  const over = $derived(entered !== null && cards.has(entered) ? entered : null);
  /** Where the job shown is: one that was retried is under the latest. */
  const place = $derived(shown && findJob(diagram, shown));
  const shownId = $derived(place?.job.job?.id ?? null);

  const sizes = $derived.by(() => {
    const count = Math.max(1, columns.length);
    const room = unscaled(width) - 2 * PADDING;
    const gap = diagram.edges.length === 0 ? GAP.noLines : Math.max(GAP.min, Math.min(GAP.max, (room - count * CARD.min) / Math.max(1, count - 1)));
    const card = (room - (count - 1) * gap) / count;
    return { gap, card: card < CARD.min ? CARD.scrolled : Math.min(CARD.max, card) };
  });

  const drawn = $derived(diagramLines(boxes, diagram.edges, scaled(sizes.gap), scaled(1)));
  /** The card whose lines stand out. Those between stages say nothing of the
   *  jobs, only what comes first. */
  const hot = $derived.by(() => {
    const id = over ?? place?.card.id;
    return id === undefined || cards.get(id)?.kind === 'stage' ? null : id;
  });
  const isHot = (line: { from: string; to: string }) => line.from === hot || line.to === hot;
  const paths = $derived({ all: drawn.lines.map(line => line.d).join(''), hot: drawn.lines.filter(isHot).map(line => line.d).join('') });
  const hotNodes = $derived(new Set(drawn.lines.filter(isHot).map(line => line.to)));

  /** The cards that have a line to the one under the mouse. */
  const near = $derived.by(() => {
    if (over === null || hot === null || diagram.edges.length === 0) return null;
    return new Set([over, ...diagram.edges.filter(isHot).flatMap(({ from, to }) => [from, to])]);
  });

  /** On GitLab a job tells what it waits for itself: which others go with one.
   *  Null for one on its own, with nothing to point out. */
  function relatedTo(job: PipelineJob | null | undefined): ((row: CardJob) => boolean) | null {
    if (!job || job.stage === null) return null;
    const goesWith = ({ job: other }: CardJob) => other !== null && ((job.needs ?? []).includes(other.name) || (other.needs ?? []).includes(job.name));
    return columns.some(column => column.some(card => card.jobs.some(goesWith))) ? row => row.job?.name === job.name || goesWith(row) : null;
  }
  const relatedToOver = $derived(relatedTo(overJob?.job));
  /** As the lines on GitHub: of the job under the mouse, else of the one shown. */
  const isRelated = $derived(relatedToOver ?? relatedTo(place?.job.job));

  const needsOf = (card: Card) => card.needs.flatMap(id => { const need = cards.get(id); return need ? [cardName(need)] : []; });

  const all = (selector: string) => [...(graph?.querySelectorAll<HTMLElement>(selector) ?? [])];

  function measure() {
    if (!graph) return;
    const origin = graph.getBoundingClientRect();
    const column = new Map(columns.flatMap((cards, i) => cards.map(({ id }) => [id, i])));
    const next = all('[data-card]').flatMap((el): CardBox[] => {
      const id = el.dataset.card!;
      const card = cards.get(id);
      if (!card) return [];
      const { left, right, top, bottom } = el.getBoundingClientRect();
      const first = el.querySelector<HTMLElement>('.card-head, .job-row') ?? el;
      return [{
        id, column: column.get(id)!, left: left - origin.left, right: right - origin.left, top: top - origin.top, bottom: bottom - origin.top,
        port: top - origin.top + first.offsetTop + first.offsetHeight / 2,
      }];
    });
    if (JSON.stringify(next) !== JSON.stringify(boxes)) boxes = next;
    showEdges();
    keepStop();
  }

  function showEdges() {
    if (!canvas) return;
    const { scrollLeft, clientWidth, scrollWidth } = canvas;
    const next = { left: scrollLeft > 2, right: scrollLeft + clientWidth < scrollWidth - 2 };
    if (next.left !== edges.left || next.right !== edges.right) edges = next;
  }

  followCards(() => graph, () => columns, measure);

  // A card that folds changes its size on every frame, and the lines follow.
  $effect(() => {
    void columns;
    const resize = new ResizeObserver(measure);
    for (const card of all('[data-card]')) resize.observe(card);
    return () => resize.disconnect();
  });
  $effect(() => {
    void sizes;
    untrack(measure);
  });

  const rowOf = (id: string | null) => all('[data-job]').find(row => row.dataset.job === id);

  const glide = new DiagramGlide();
  /** The view opens where it is to be. */
  let opened = false;
  // Bring the job shown into view; not when only the jobs were read again.
  $effect(() => {
    void shownId;
    const moves = opened;
    opened = true;
    // The panel that opens for it takes some of the room first.
    void tick().then(() => {
      const row = rowOf(shownId);
      const card = row?.closest<HTMLElement>('[data-card]');
      if (canvas && graph && row && card) glide.reveal(canvas, graph, row, card, moves);
    });
  });

  // --- Keyboard: one stop for Tab, and the arrows from there ---

  let stop: HTMLElement | null = null;

  function setStop(el: HTMLElement | null) {
    for (const nav of all('[data-nav], .job-action')) nav.tabIndex = -1;
    stop = el;
    if (!el) return;
    el.tabIndex = 0;
    const action = el.parentElement?.querySelector<HTMLElement>(':scope > .job-action');
    if (action) action.tabIndex = 0;
  }

  function keepStop() {
    const navs = all('[data-nav]');
    setStop(navs.find(nav => nav === stop) ?? navs.find(nav => nav.getAttribute('aria-pressed') === 'true') ?? navs.at(0) ?? null);
  }

  function onfocusin({ target }: FocusEvent) {
    if (target instanceof HTMLElement && target.matches('[data-nav]')) setStop(target);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || !(e.target instanceof HTMLElement)) return;
    const from = e.target.closest<HTMLElement>('.column');
    if (!from) return;
    const navsOf = (column: Element) => [...column.querySelectorAll<HTMLElement>('[data-nav]')];
    let to: HTMLElement | undefined;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const places = all('.column').filter(column => navsOf(column).length > 0);
      const next = places[places.indexOf(from) + (e.key === 'ArrowLeft' ? -1 : 1)];
      const middle = (el: HTMLElement) => { const { top, height } = el.getBoundingClientRect(); return top + height / 2; };
      const y = middle(e.target);
      if (next) to = navsOf(next).reduce((best, nav) => (Math.abs(middle(nav) - y) < Math.abs(middle(best) - y) ? nav : best));
    } else {
      to = menuItemForKey(e.key, navsOf(from), e.target);
      if (!to) return;
    }
    e.preventDefault();
    e.stopPropagation();
    to?.focus();
  }

  /** Call it before the room for the diagram changes, and what it returns after:
   *  the cards move to their new place. */
  export function keepPlace(): () => void {
    return graph ? glide.from(graph) : () => {};
  }

  /** Give a job the focus, as when its log is closed; its card, where that is
   *  folded. */
  export function focusJob(job: { id: string; name: string }) {
    const found = findJob(diagram, job);
    if (!found) return;
    const card = all('[data-card]').find(el => el.dataset.card === found.card.id);
    (rowOf(found.job.job?.id ?? null) ?? card?.querySelector<HTMLElement>('[data-nav]'))?.focus();
  }
</script>

<div class="diagram motion-content" class:more-left={edges.left} class:more-right={edges.right}>
  <div class="canvas" bind:this={canvas} bind:clientWidth={width} onscroll={showEdges}>
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="graph" role="group" aria-label={t('pipelines.jobs')} style="--gap: {rem(sizes.gap)}; --card-width: {rem(sizes.card)};" bind:this={graph} {onkeydown} {onfocusin}>
      <svg class="lines" aria-hidden="true">
        {#if paths.all}
          <path class="glow" d={paths.all} />
          <path d={paths.all} />
        {/if}
        {#if paths.hot}
          <path class="glow hot" d={paths.hot} />
          <path class="hot" d={paths.hot} />
        {/if}
      </svg>
      {#each columns as column, i (i)}
        <div class="column">
          {#each column as card (card.id)}
            <JobCard
              {card}
              needs={needsOf(card)}
              shown={shownId}
              far={near !== null && !near.has(card.id)}
              onHover={(on) => { entered = on ? card.id : null; }}
              {isRelated}
              dims={relatedToOver !== null}
              onHoverJob={(job) => { overJob = job; }}
              {...actions}
            />
          {/each}
        </div>
      {/each}
      <svg class="nodes" aria-hidden="true">
        {#each drawn.nodes as { card, x, y } (card)}
          <g class="node" class:hot={hotNodes.has(card)}>
            <circle cx={x} cy={y} r={scaled(4)} />
          </g>
        {/each}
      </svg>
    </div>
  </div>
</div>

<style>
  .diagram {
    --line: color-mix(in srgb, var(--text-secondary) 50%, var(--bg-primary));
    --node: color-mix(in srgb, var(--text-secondary) 80%, var(--bg-primary));
    position: relative;
    display: flex;
    min-height: 0;
    background: var(--bg-primary);
  }

  .canvas {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    overflow: auto;
  }

  /* More cards that way. */
  .diagram::before, .diagram::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    width: 4rem;
    z-index: 3;
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--motion-hover);
  }

  .diagram::before { left: 0; background: linear-gradient(90deg, var(--bg-primary), transparent); }
  .diagram::after { right: 0; background: linear-gradient(-90deg, var(--bg-primary), transparent); }
  .more-left::before, .more-right::after { opacity: 1; }

  .graph {
    position: relative;
    display: flex;
    flex-shrink: 0;
    gap: var(--gap);
    margin: 0 auto;
    padding: 2.4rem;
  }

  .column {
    display: flex;
    flex-direction: column;
    gap: 2.6rem;
    width: var(--card-width);
  }

  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .nodes { z-index: 2; }

  path {
    fill: none;
    stroke: var(--line);
    stroke-width: 0.2rem;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  path.hot { stroke: var(--accent); }
  .glow { stroke-width: 0.5rem; opacity: 0.1; }

  .node circle { fill: var(--node); transition: fill var(--motion-hover); }
  .node.hot circle { fill: var(--accent); }

  /* No room for columns: the cards one below the other, in their order. */
  @container (max-width: 48rem) {
    .graph { flex-direction: column; gap: 1.2rem; width: 100%; padding: 1.2rem; }
    .column { width: 100%; gap: 1.2rem; }
    svg { display: none; }
    .diagram::before, .diagram::after { display: none; }
  }
</style>
