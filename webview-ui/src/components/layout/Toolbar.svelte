<script lang="ts">
  import { onMount } from 'svelte';
  import { slideMark } from '../../lib/actions/slide-mark';
  import { tooltip } from '../../lib/actions/tooltip';
  import { openFetchFlow } from '../../lib/fetch-flow';
  import { t } from '../../lib/i18n/index.svelte';
  import { endsOperating } from '../../lib/operating';
  import { openPullFlow } from '../../lib/pull-flow';
  import { openPushFlow } from '../../lib/push-flow';
  import { branchStore } from '../../lib/stores/branches.svelte';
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
  }
  let { onRefresh = () => {} }: Props = $props();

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
</script>

<div class="toolbar">
  <div class="toolbar-left">
    <RepoPicker />
    {#if isDetached}
      <span class="current-branch motion-content" use:tooltip={branchStore.head.hash || detachedSha}>
        <i class="codicon codicon-git-commit branch-icon"></i>
        <span class="branch-name">{detachedSha}</span>
      </span>
    {:else if branchStore.currentBranch}
      <span class="current-branch motion-content" use:tooltip={branchStore.currentBranch.name}>
        <i class="codicon codicon-git-branch branch-icon"></i>
        <span class="branch-name">{branchStore.currentBranch.name}</span>
      </span>
    {/if}
  </div>

  <div class="toolbar-center pick-one" use:slideMark={uiStore.viewMode}>
    <button
      class="view-tab"
      class:active={uiStore.viewMode === 'graph'}
      aria-pressed={uiStore.viewMode === 'graph'}
      onclick={() => { uiStore.viewMode = 'graph'; }}
    >
      {t('toolbar.history')}
    </button>
    <button
      class="view-tab"
      class:active={uiStore.viewMode === 'pipelines'}
      aria-pressed={uiStore.viewMode === 'pipelines'}
      onclick={() => { uiStore.viewMode = 'pipelines'; }}
    >
      {t('toolbar.pipelines')}
    </button>
    <button
      class="view-tab"
      class:active={uiStore.viewMode === 'log'}
      aria-pressed={uiStore.viewMode === 'log'}
      onclick={() => { uiStore.viewMode = 'log'; }}
    >
      {t('toolbar.log')}
    </button>
    <button
      class="view-tab"
      class:active={uiStore.viewMode === 'stats'}
      aria-pressed={uiStore.viewMode === 'stats'}
      onclick={() => { uiStore.viewMode = 'stats'; }}
    >
      {t('toolbar.stats')}
    </button>
  </div>

  <div class="toolbar-right">
    <ToolbarButton icon="cloud-download" label={t('toolbar.fetchAll')} operation="fetch" onclick={openFetchFlow} />
    <ToolbarButton
      icon="arrow-down"
      label={t('toolbar.pullDesc')}
      operation="pull"
      badge={{ count: behind, label: t('toolbar.behindCount', { count: behind }), kind: 'pull' }}
      onclick={() => openPullFlow()}
    />
    <ToolbarButton
      icon={!hasUpstream && branchStore.currentBranch ? 'cloud-upload unpublished-icon' : 'arrow-up'}
      label={t('toolbar.pushDesc')}
      operation="push"
      badge={{ count: ahead, label: t('toolbar.aheadCount', { count: ahead }), kind: 'push' }}
      onclick={() => openPushFlow()}
    />
    <span class="separator"></span>
    <ToolbarButton icon="archive" label={t('toolbar.stashDesc')} onclick={() => modalStore.openStashSave()} />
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
    column-gap: 12px;
    height: 44px;
    padding: 0 14px;
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border-color);
    flex-shrink: 0;
  }

  .toolbar-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .current-branch {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 0 10px;
    height: 26px;
    min-width: 0;
    max-width: 180px;
    background: var(--button-bg);
    color: var(--button-fg);
    border-radius: 6px;
    font-size: inherit;
    font-weight: normal;
  }

  .branch-icon {
    font-size: 14px;
  }

  .branch-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .toolbar-center {
    display: flex;
    align-items: center;
    gap: 1px;
    background: rgba(128, 128, 128, 0.12);
    border-radius: 5px;
    padding: 2px;
  }

  .view-tab {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 11px;
    font-size: inherit;
    border-radius: 4px;
    background: transparent;
    color: var(--text-secondary);
    font-weight: normal;
    white-space: nowrap;
  }

  .view-tab:hover:not(.active) {
    color: var(--text-primary);
    background: rgba(128, 128, 128, 0.1);
  }

  .toolbar-right {
    display: flex;
    align-items: center;
    justify-self: end;
    gap: 3px;
  }

  .separator {
    width: 1px;
    height: 18px;
    background: var(--border-color);
    margin: 0 4px;
  }

  @media (max-width: 800px) {
    .view-tab { padding: 3px 7px; }
  }

  /* No room for all three beside each other: the views get their own line. */
  @media (max-width: 680px) {
    .toolbar {
      grid-template-columns: minmax(0, 1fr) auto;
      height: auto;
      padding: 4px 14px 6px;
      row-gap: 4px;
    }

    .toolbar-center {
      grid-row: 2;
      grid-column: 1 / -1;
      justify-self: start;
    }
  }

  /* The menus hang from here, not from their buttons (ToolbarMenu). */
  @media (max-width: 520px) {
    .toolbar-right { position: relative; }
  }

  @media (max-width: 420px) {
    .toolbar { padding: 4px 8px 6px; column-gap: 8px; }
    .toolbar-left { gap: 4px; }
    .current-branch { padding: 0 6px; }
    .toolbar-right { gap: 0; }
    .separator { display: none; }
  }
</style>
