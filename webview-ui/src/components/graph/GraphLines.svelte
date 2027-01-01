<script lang="ts">
  // The graph's rails, merge links and commit dots for the rows on screen,
  // SourceGit-style. It draws only: rows sit beneath it and take the pointer.
  import type { GraphDotData, GraphLinkData } from '../../lib/types';
  import { laneX } from '../../lib/graph-viewport';
  import { resolveGraphColor } from '../../lib/utils/graph-color';
  import { graphColorsStore } from '../../lib/stores/graph-colors.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { scaled } from '../../lib/ui-scale.svelte';

  interface Props {
    /** On-screen rails, each with its precomputed SVG path. */
    paths: Array<{ color: number; colorOverride?: string; unreachable?: boolean; d: string }>;
    links: GraphLinkData[];
    /** On-screen dots, one per rendered row in order. */
    dots: GraphDotData[];
    width: number;
    height: number;
    rowHeight: number;
  }

  let { paths, links, dots, width, height, rowHeight }: Props = $props();

  // Reflog-only commits (#64): gray rails and the uncommitted node's dashed
  // gray ring, so they read as history no ref holds any more.
  const UNREACHABLE_COLOR = '#888888';
  const unreachableDash = $derived(`${scaled(3)} ${scaled(2)}`);
  const maskId = $props.id();

  function nodeGapRadius(dot: GraphDotData): number {
    const nodeRadius = dot.fold ? 6.25
      : dot.uncommitted || dot.unreachable ? 5.75
      : dot.type === 'head' ? 6
      : dot.type === 'merge' ? 4.75
      : 4;
    return scaled(nodeRadius + 1.5);
  }

  /** The codicon font's `pinned`. */
  const PIN_GLYPH = '\ueba0';

  // Miter joins keep angular elbows sharp; rounded mode leaves the attribute unset.
  let lineJoin = $derived(uiStore.graphStyle === 'angular' ? ('miter' as const) : undefined);

</script>

<svg
  class="graph-lines"
  {width}
  style="position: absolute; top: 0; height: {height}px; overflow: hidden;"
>
  <defs>
    <mask id={maskId} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" {width} height={height}>
      <rect x="0" y="0" {width} height={height} fill="white" />
      {#each dots as dot}
        <circle cx={laneX(dot.center.x)} cy={dot.center.y * rowHeight} r={nodeGapRadius(dot)} fill="black" />
      {/each}
    </mask>
  </defs>
  <g class="graph-rails" mask={`url(#${maskId})`}>
    <!-- Paths: continuous branch lines -->
    {#each paths as path}
      {@const pathColor = resolveGraphColor(graphColorsStore.palette, path.color, path.colorOverride)}
      {#if path.d && path.unreachable}
        <!-- Reflog-only stretch (#64): gray, no glow -->
        <path d={path.d} fill="none" stroke={UNREACHABLE_COLOR} stroke-width={scaled(2)} opacity="0.85" stroke-linecap="round" stroke-linejoin={lineJoin} />
      {:else if path.d}
        <path d={path.d} fill="none" stroke={pathColor} stroke-width={scaled(5)} opacity="0.07" stroke-linecap="round" stroke-linejoin={lineJoin} />
        <path d={path.d} fill="none" stroke={pathColor} stroke-width={scaled(2)} opacity="0.85" stroke-linecap="round" stroke-linejoin={lineJoin} />
      {/if}
    {/each}

    <!-- Links: merge connection curves -->
    {#each links as link}
      {@const linkColor = resolveGraphColor(graphColorsStore.palette, link.color, link.colorOverride)}
      {@const sx = laneX(link.start.x)}
      {@const sy = link.start.y * rowHeight}
      {@const cx = laneX(link.control.x)}
      {@const cy = link.control.y * rowHeight}
      {@const ex = laneX(link.end.x)}
      {@const ey = link.end.y * rowHeight}
      {@const linkD = uiStore.graphStyle === 'angular'
        ? `M ${sx} ${sy} L ${cx} ${cy} L ${ex} ${ey}`
        : `M ${sx} ${sy} Q ${cx} ${cy}, ${ex} ${ey}`}
      {#if link.unreachable}
        <path
          d={linkD}
          fill="none" stroke={UNREACHABLE_COLOR} stroke-width={scaled(2)} opacity="0.85" stroke-linecap="round" stroke-linejoin={lineJoin}
        />
      {:else}
        <path
          d={linkD}
          fill="none" stroke={linkColor} stroke-width={scaled(5)} opacity="0.07" stroke-linecap="round" stroke-linejoin={lineJoin}
        />
        <path
          d={linkD}
          fill="none" stroke={linkColor} stroke-width={scaled(2)} opacity="0.85" stroke-linecap="round" stroke-linejoin={lineJoin}
        />
      {/if}
    {/each}
  </g>

  <!-- Dots: commit nodes -->
  {#each dots as dot}
    {@const dotColor = dot.unreachable ? UNREACHABLE_COLOR : resolveGraphColor(graphColorsStore.palette, dot.color, dot.colorOverride)}
    {@const dx = laneX(dot.center.x)}
    {@const dy = dot.center.y * rowHeight}
    {#if dot.uncommitted}
      <circle cx={dx} cy={dy} r={scaled(5)} fill="var(--bg-primary, #1e1e1e)" stroke={UNREACHABLE_COLOR} stroke-width={scaled(1.5)} stroke-dasharray={unreachableDash} />
    {:else if dot.fold}
      <!-- Foldable merge (#95): chevron in the circle, › collapsed / ⌄ expanded -->
      <circle cx={dx} cy={dy} r={scaled(5.5)} fill="var(--bg-primary, #1e1e1e)" stroke={dotColor} stroke-width={scaled(1.5)} />
      <path
        class="fold-chevron"
        d={dot.fold === 'collapsed'
          ? `M ${dx - scaled(1.25)} ${dy - scaled(2.5)} L ${dx + scaled(1.25)} ${dy} L ${dx - scaled(1.25)} ${dy + scaled(2.5)}`
          : `M ${dx - scaled(2.5)} ${dy - scaled(1.25)} L ${dx} ${dy + scaled(1.25)} L ${dx + scaled(2.5)} ${dy - scaled(1.25)}`}
        fill="none" stroke={dotColor} stroke-width={scaled(1.5)} stroke-linecap="round" stroke-linejoin="round"
      />
    {:else if dot.unreachable}
      <!-- Reflog-only commit (#64): same dashed gray ring as the uncommitted node -->
      <circle cx={dx} cy={dy} r={scaled(5)} fill="var(--bg-primary, #1e1e1e)" stroke={dotColor} stroke-width={scaled(1.5)} stroke-dasharray={unreachableDash} />
    {:else if dot.type === 'head'}
      <circle cx={dx} cy={dy} r={scaled(5)} fill="var(--bg-primary, #1e1e1e)" stroke={dotColor} stroke-width={scaled(2)} />
    {:else if dot.type === 'merge'}
      <circle cx={dx} cy={dy} r={scaled(4)} fill="var(--bg-primary, #1e1e1e)" stroke={dotColor} stroke-width={scaled(1.5)} />
      <circle cx={dx} cy={dy} r={scaled(2)} fill={dotColor} />
    {:else}
      <circle cx={dx} cy={dy} r={scaled(4)} fill={dotColor} />
    {/if}
    {#if dot.pinned}
      <!-- Above the node, whose own shape says HEAD, merge or fold -->
      <text class="pin" x={dx} y={dy - scaled(7)} fill={dotColor}>{PIN_GLYPH}</text>
    {/if}
  {/each}
</svg>

<style>
  /* Above the rows, so nodes and lines stay visible. */
  .graph-lines {
    pointer-events: none;
    z-index: 3;
  }

  /* Outlined in the background color, to stand out from a line behind it. */
  .pin {
    font: 1rem/1 codicon;
    text-anchor: middle;
    stroke: var(--bg-primary, #1e1e1e);
    stroke-width: 0.3rem;
    paint-order: stroke;
  }
</style>
