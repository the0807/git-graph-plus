<script lang="ts">
  import { onMount } from 'svelte';
  import { slideMark } from '../../lib/actions/slide-mark';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { openFetchFlow } from '../../lib/fetch-flow';
  import { t } from '../../lib/i18n/index.svelte';
  import { endsOperating } from '../../lib/operating';
  import { openPullFlow } from '../../lib/pull-flow';
  import { openPushFlow } from '../../lib/push-flow';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { onHostMessage } from '../../lib/utils/host-request';
  import FlowMenu from './FlowMenu.svelte';
  import MoreMenu from './MoreMenu.svelte';
  import RepoPicker from './RepoPicker.svelte';
  import ToolbarButton from './ToolbarButton.svelte';

  interface Props {
    onRefresh?: () => void;
    /** HEAD's row can't be seen in the graph. */
    headAway?: boolean;
    onGoToHead?: () => void;
  }
  let { onRefresh = () => {}, headAway = false, onGoToHead = () => {} }: Props = $props();

  onMount(() => onHostMessage(msg => {
    if (uiStore.operating && endsOperating(uiStore.operating, msg)) uiStore.operating = null;
  }));

  // A "gone" upstream (remote branch deleted) is treated as no upstream so the
  // push button shows the unpublished state and offers to re-create it.
  const hasUpstream = $derived(!!branchStore.currentBranch?.upstream && !branchStore.currentBranch?.upstreamGone);
  const ahead = $derived(branchStore.currentBranch?.ahead ?? 0);
  const behind = $derived(branchStore.currentBranch?.behind ?? 0);

  // Detached HEAD (also while rebasing or bisecting): there is no branch name
  // to show, so the badge falls back to the short HEAD SHA (matching git's
  // "detached at <sha>").
  const isDetached = $derived(branchStore.head.detached);
  const detachedSha = $derived(
    shortHash(branchStore.head.hash) || t('toolbar.detachedHead'),
  );

  const headName = $derived(isDetached ? detachedSha : branchStore.currentBranch?.name);
  // One folded away (#95) or not loaded yet still counts: the jump brings it in.
  const hasHead = $derived(commitStore.headHash !== null || branchStore.head.hash !== '');
  const goToHeadTip = (node: HTMLElement) => {
    const full = isDetached ? branchStore.head.hash : ifCut(headName ?? '')(node);
    return [hasHead && t('toolbar.jumpToHead'), full].filter(Boolean).join('\n') || undefined;
  };

  const VIEWS = [
    { mode: 'graph', icon: 'git-commit', label: 'toolbar.history' },
    { mode: 'pipelines', icon: 'play-circle', label: 'toolbar.pipelines' },
    { mode: 'log', icon: 'history', label: 'toolbar.log' },
    { mode: 'stats', icon: 'graph', label: 'toolbar.stats' },
  ] as const;
</script>

<div class="toolbar">
  <div class="toolbar-left">
    <div class="place">
      <RepoPicker />
      <!-- Known sooner than the repository, which would push it aside: they show together.
           After a switch, not the branch of the repository before. -->
      {#if uiStore.activeRepo && !branchStore.outdated && headName}
        <button
          class="current-branch motion-content"
          class:away={headAway}
          onclick={() => onGoToHead()}
          disabled={!hasHead}
          aria-label="{headName} - {t('toolbar.jumpToHead')}"
          use:tooltip={goToHeadTip}
        >
          <i class="codicon codicon-{isDetached ? 'git-commit' : 'git-branch'} branch-icon"></i>
          <span class="branch-name">{headName}</span>
        </button>
      {/if}
    </div>
  </div>

  <div class="toolbar-center underline-tabs" use:slideMark={uiStore.viewMode}>
    {#each VIEWS as view (view.mode)}
      <button
        class="view-tab"
        class:active={uiStore.viewMode === view.mode}
        aria-pressed={uiStore.viewMode === view.mode}
        onclick={() => { uiStore.viewMode = view.mode; }}
      >
        <i class="codicon codicon-{view.icon}" aria-hidden="true"></i>
        {t(view.label)}
      </button>
    {/each}
  </div>

  <div class="toolbar-right">
    <ToolbarButton icon="cloud-download" label={t('fetch.title')} operation="fetch" onclick={openFetchFlow} />
    <ToolbarButton
      icon="arrow-down"
      label={t('pull.title')}
      operation="pull"
      badge={{ count: behind, label: t('toolbar.behindCount', { count: behind }), kind: 'pull' }}
      onclick={() => openPullFlow()}
    />
    <ToolbarButton
      icon={!hasUpstream && branchStore.currentBranch ? 'cloud-upload unpublished-icon' : 'arrow-up'}
      label={!hasUpstream && branchStore.currentBranch ? t('toolbar.publish') : t('push.title')}
      operation="push"
      badge={{ count: ahead, label: t('toolbar.aheadCount', { count: ahead }), kind: 'push' }}
      onclick={() => openPushFlow()}
    />
    <span class="separator"></span>
    <ToolbarButton icon="archive" label={t('stash.stash')} onclick={() => modalStore.openStashSave()} />
    <FlowMenu />
    <MoreMenu {onRefresh} />
  </div>
</div>

<style>
  .toolbar {
    display: grid;
    /* The sides are as wide as each other, so the views stay where they are
       when the repository and the branch come in. */
    grid-template-columns: minmax(0, 1fr) auto minmax(max-content, 1fr);
    align-items: center;
    column-gap: 1.2rem;
    height: var(--toolbar-height);
    padding: 0 var(--gutter);
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border-color);
    flex-shrink: 0;
  }

  .toolbar-left {
    display: flex;
    min-width: 0;
  }

  /* Where you are, in one box: the repository, then what is checked out. */
  .place {
    display: flex;
    min-width: 0;
    height: var(--control-height);
    border-radius: var(--radius-control);
  }

  /* Not while it is empty: before the repository is known. */
  .place:has(> :global(*)) {
    background: var(--fill-soft);
    border: 1px solid var(--fill);
  }

  .place > :global(.repo-pill-wrapper:not(:last-child) .repo-pill) {
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }

  .current-branch {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    max-width: 22rem;
    padding: 0 0.9rem;
    background: transparent;
    color: var(--text-primary);
    font-weight: 600;
    border-left: 1px solid var(--fill);
    border-radius: var(--radius-control);
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
    cursor: pointer;
    transition: background var(--motion-tint), color var(--motion-tint);
  }

  .current-branch:hover:not(:disabled) {
    background: var(--fill);
    transition-duration: var(--motion-hover);
  }
  .current-branch:disabled { cursor: default; }

  .current-branch.away {
    background: var(--accent-soft);
    color: var(--accent-text);
  }

  .current-branch.away:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 26%, transparent); }

  .branch-icon {
    flex-shrink: 0;
    font-weight: normal;
  }

  .branch-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* As high as the bar: the line under the shown view lies on its border. */
  .toolbar-center { align-self: stretch; }

  .view-tab .codicon { font-size: 1.4rem; }
  /* Narrower than the others in its box: without the blank beside it, the line
     under the view would seem to start too far to the left. */
  .view-tab .codicon-git-commit { margin-inline: -0.4rem; }

  .toolbar-right {
    display: flex;
    align-items: center;
    justify-self: end;
    gap: 0.3rem;
  }

  .separator {
    width: 1px;
    height: 1.8rem;
    background: var(--border-color);
    margin: 0 0.4rem;
  }

  /* Below this, the views have a line of their own again, with room for the icons. */
  @container page (76rem < width <= 86rem) {
    .view-tab .codicon { display: none; }
  }

  /* No room for all three beside each other: the views get their own line. */
  @container page (max-width: 76rem) {
    .toolbar {
      grid-template-columns: minmax(0, 1fr) auto;
      height: auto;
      padding: 0.5rem var(--gutter) 0;
      row-gap: 0.2rem;
    }

    .toolbar-center {
      grid-row: 2;
      grid-column: 1 / -1;
      justify-self: center;
      height: 3rem;
    }
  }

  /* The menus hang from here, not from their buttons (ToolbarMenu). */
  @container page (max-width: 52rem) {
    .toolbar-right { position: relative; }
  }

  @container page (max-width: 42rem) {
    .toolbar { padding: 0.5rem 0.8rem 0; column-gap: 0.8rem; }
    .toolbar-right { gap: 0; }
    .separator { display: none; }
  }
</style>
