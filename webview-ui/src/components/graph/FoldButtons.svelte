<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { setMergeCollapsed } from '../../lib/graph-fold';
  import { laneX, rowHeight } from '../../lib/graph-viewport';
  import { scaled } from '../../lib/ui-scale.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import type { Commit, GraphDotData } from '../../lib/types';

  // Fold hit targets: the graph's SVG ignores pointer events (rows sit beneath
  // it), so foldable merge dots get their own small buttons on top. For the mouse:
  // the keyboard folds with the arrow keys, and the graph is one tab stop.

  interface Props {
    /** The dots on screen, and the commit of each. */
    dots: readonly GraphDotData[];
    commits: readonly { commit: Commit }[];
    width: number;
    height: number;
    onContextMenu: (e: MouseEvent, commit: Commit) => void;
  }

  let { dots, commits, width, height, onContextMenu }: Props = $props();
</script>

<div class="fold-hits" style="width: {width}px; height: {height}px;">
  {#each dots as dot, i}
    {@const hitCommit = commits[i]?.commit}
    {#if dot.fold && hitCommit}
      <button
        class="fold-hit"
        tabindex={-1}
        style="left: {laneX(dot.center.x) - scaled(7)}px; top: {dot.center.y * rowHeight() - scaled(7)}px;"
        aria-label={dot.fold === 'collapsed' ? t('graph.expandMerge') : t('graph.collapseMerge')}
        use:tooltip={dot.fold === 'collapsed' ? t('graph.expandMerge') : t('graph.collapseMerge')}
        onpointerdown={(e) => e.stopPropagation()}
        onmousedown={(e) => e.stopPropagation()}
        onclick={(e) => { e.stopPropagation(); setMergeCollapsed(hitCommit.hash, dot.fold !== 'collapsed'); }}
        oncontextmenu={(e) => { e.stopPropagation(); onContextMenu(e, hitCommit); }}
      ></button>
    {/if}
  {/each}
</div>

<style>
  .fold-hits {
    position: absolute;
    top: 0;
    /* Clip like the SVG so a marker on a clipped lane can't cover the message column. */
    overflow: hidden;
    pointer-events: none;
    z-index: 4;
  }

  .fold-hit {
    position: absolute;
    width: 1.4rem;
    height: 1.4rem;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    cursor: pointer;
    pointer-events: auto;
  }
</style>
