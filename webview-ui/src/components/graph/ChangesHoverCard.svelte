<script lang="ts">
  import { UNCOMMITTED_HASH } from '../../../../src/git/uncommitted';
  import { lastSegment, tildePath } from '../../../../src/utils/path';
  import { statusColor, statusLabel } from '../../lib/file-status';
  import { t } from '../../lib/i18n/index.svelte';
  import { leaveCopy } from '../../lib/leave-copy';
  import { REF_COLORS, worktreeIcon } from '../../lib/ref-badge';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { changesHover } from '../../lib/stores/changes-hover.svelte';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import { graphColorsStore } from '../../lib/stores/graph-colors.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { Ref } from '../../lib/types';
  import RefBadge from '../common/RefBadge.svelte';

  // What a row of uncommitted changes is about, and what its number is made of.
  // The letters are those of the list of files. The folder is told of another
  // worktree alone: this one's is open.

  const GAP = 6;
  const MARGIN = 10;

  const at = $derived(changesHover.at);
  // From the store, so that it follows the counts while it is open.
  const changes = $derived(at ? commitStore.commits.find(c => c.hash === at.hash)?.uncommitted : undefined);
  /** The worktree, by the badge its branch has in the graph. A detached one has
   *  its folder's name, on a worktree's badge too. */
  const place = $derived.by((): { ref: Ref; icon?: string; color?: string } => {
    const { worktree } = changes ?? {};
    const branch = branchStore.currentBranch;
    if (!worktree && branch) return { ref: { type: 'head', name: branch.name }, color: graphColorsStore.laneColorOf(branch.hash) };
    const { name, isMain } = worktree ?? { name: lastSegment(uiStore.activeRepo), isMain: true };
    return { ref: { type: 'branch', name }, icon: worktreeIcon({ isMain }), color: REF_COLORS.worktree };
  });
  const kinds = $derived(changes ? [
    { status: 'M', count: changes.modified },
    { status: 'A', count: changes.added },
    { status: 'D', count: changes.deleted },
  ].filter(({ count }) => count > 0) : []);
  const sides = $derived(changes ? [
    { label: t('details.staged'), count: changes.staged },
    { label: t('details.unstaged'), count: changes.unstaged },
  ].filter(({ count }) => count > 0) : []);
  /** The folder's path, its name with the slash before it apart: where it is
   *  gives way to that. */
  const folder = $derived.by(() => {
    if (!changes?.worktree) return null;
    const path = tildePath(changes.worktree.path, uiStore.homeDir);
    const cut = Math.max(0, path.lastIndexOf(lastSegment(path)) - 1);
    return { parent: path.slice(0, cut), name: path.slice(cut) };
  });

  let height = $state(0);
  let width = $state(0);
  // Over the text only where that has the room which is missing under it.
  const below = $derived.by(() => {
    if (!at) return true;
    const under = window.innerHeight - at.anchor.bottom;
    return under >= GAP + height || under >= at.anchor.top;
  });
  const left = $derived(at ? Math.max(MARGIN, Math.min(at.anchor.left, window.innerWidth - width - MARGIN)) : 0);
</script>

{#if at && changes}
  <div
    class="changes-card card-surface motion-popup"
    class:motion-up={!below}
    out:leaveCopy
    role="tooltip"
    bind:offsetHeight={height}
    bind:offsetWidth={width}
    style="left: {left}px; {below ? `top: ${at.anchor.bottom + GAP}px` : `bottom: ${window.innerHeight - at.anchor.top + GAP}px`};"
  >
    <div class="place"><RefBadge ref={place.ref} icon={place.icon} laneColor={place.color} /></div>
    {#if folder}
      <div class="path"><i class="codicon codicon-folder"></i><span class="parent truncate" class:long={folder.parent.length > 5}>{folder.parent}</span><span class="truncate">{folder.name}</span></div>
    {/if}
    <div class="counts">
      <div class="line">
        <span>{t('graph.changedFiles')} <b>{changes.total}</b></span>
        <span class="kinds">
          {#each kinds as { status, count } (status)}
            <span><span role="img" aria-label={statusLabel(status)} style="color: {statusColor(status)}">{status}</span> <b>{count}</b></span>
          {/each}
        </span>
      </div>
      <div class="line sides">
        {#each sides as { label, count } (label)}<span>{label} <b>{count}</b></span>{/each}
      </div>
    </div>
    {#if at.hash === UNCOMMITTED_HASH}<div class="hint">{t('graph.clickToOpenScm')}</div>{/if}
  </div>
{/if}

<style>
  /* As the card of a commit (CommitHoverCard), but only as wide as it needs. */
  .changes-card {
    position: fixed;
    z-index: 2000;
    box-sizing: border-box;
    max-width: min(36rem, calc(100vw - 2rem));
    padding: 1.2rem;
    font-size: var(--text-base);
    pointer-events: none;
  }

  .place {
    display: flex;
    font-size: 0.85em;
  }

  .path, .hint, .sides { font-size: 0.9em; }

  .path, .hint { color: var(--text-secondary); }

  .path {
    display: flex;
    align-items: center;
    margin-top: 0.6rem;
  }

  .path .codicon {
    flex-shrink: 0;
    margin-right: 0.5rem;
    font-size: 1.4rem;
  }

  .path .truncate { min-width: 0; }

  .path .parent { flex-shrink: 1000000; }

  /* Without a bit of it, a long name would look like a folder at the root. */
  .path .parent.long { min-width: 3em; }

  .counts {
    margin-top: 1rem;
    padding-top: 1rem;
    border-top: 1px solid var(--border-color);
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
  }

  .counts b {
    font-weight: 600;
    color: var(--text-primary);
  }

  .line, .kinds {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
  }

  .line { gap: 0.4rem 1.6rem; }

  .kinds { gap: 0.4rem 1.2rem; }

  .sides { margin-top: 0.6rem; }

  .hint {
    margin-top: 1rem;
    padding-top: 0.8rem;
    border-top: 1px solid var(--border-color);
  }
</style>
