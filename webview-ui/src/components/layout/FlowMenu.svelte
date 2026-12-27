<script lang="ts">
  import { onMount } from 'svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { toolbarFlowMenu } from '../../lib/flow-menu';
  import { t } from '../../lib/i18n/index.svelte';
  import { leaveCopy } from '../../lib/leave-copy';
  import { menuEntries } from '../../lib/menu';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { commitStore } from '../../lib/stores/commits.svelte';
  import { flowStore } from '../../lib/stores/flow.svelte';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { FlowBranches } from '../../lib/types';
  import { Dropdown } from '../../lib/utils/dropdown.svelte';
  import { onHostMessage } from '../../lib/utils/host-request';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import ToolbarButton from './ToolbarButton.svelte';
  import ToolbarMenu from './ToolbarMenu.svelte';

  // New branch, tag and worktree, sync/finish and Git Flow.

  const vscode = getVsCodeApi();
  const dropdown = new Dropdown();

  let defaultBranch = $state<string | null>(null);
  const flowStatus = $derived(flowStore.status);
  let flowBranches = $state<FlowBranches>({});
  const flowMenu = $derived(toolbarFlowMenu(flowBranches));

  // The type whose flyout is open: under the pointer, or with the focus in it, so
  // Tab onto a type opens its flyout and Tab on through it keeps it open.
  let hovered = $state<string | null>(null);
  let focused = $state<string | null>(null);

  function openFlowDropdown() {
    hovered = focused = null;
    dropdown.toggle();
    // Asked again on every open, as it can change outside the extension. What
    // is known stays until the answers come, so the menu doesn't jump.
    if (dropdown.open) askFlowState();
  }

  function askFlowState() {
    vscode.postMessage({ type: 'checkFlowStatus' });
    vscode.postMessage({ type: 'getFlowBranches' });
    vscode.postMessage({ type: 'getDefaultBranch' });
  }

  // Asked ahead for each repository, so the menu is right when it opens. What
  // was read of another one is dropped first.
  $effect(() => {
    if (!uiStore.activeRepo) return;
    flowStore.status = null;
    flowBranches = {};
    defaultBranch = null;
    askFlowState();
  });

  onMount(() => onHostMessage(msg => {
    if (msg.type === 'flowStatus') flowStore.status = msg.payload;
    if (msg.type === 'flowBranches') flowBranches = msg.payload;
    if (msg.type === 'defaultBranch') defaultBranch = msg.payload.name;
    if (msg.type === 'operationComplete' && msg.payload.operation.startsWith('flow')) askFlowState();
  }));

  const currentBranchName = $derived(branchStore.currentBranch?.name ?? null);
  const isDetached = $derived(branchStore.head.detached);
  const createStartPoint = $derived(
    isDetached || !currentBranchName ? (branchStore.head.hash || 'HEAD') : currentBranchName,
  );
  // Lean Sync/Finish need a real default branch that isn't the current one. A
  // repository set up for a flow goes by its own menu: these would take a
  // feature past develop, straight to main. Hidden until that is known, so they
  // aren't clicked just before they go.
  const leanEnabled = $derived(
    flowStatus?.initialized === false && !!defaultBranch && !isDetached && !!currentBranchName && currentBranchName !== defaultBranch,
  );

  function createBranchFromCurrent() {
    modalStore.openCreateBranch(createStartPoint);
  }
  // By hash, so the modal shows which commit gets the tag.
  function createTagAtHead() {
    modalStore.openCreateTag(branchStore.head.hash || 'HEAD');
  }
  function newWorktree() {
    vscode.postMessage({ type: 'worktreeAddModalRequest', payload: { startPoint: createStartPoint } });
  }
  function leanSync() {
    if (leanEnabled) modalStore.runDrag({ op: 'rebase', source: currentBranchName!, target: defaultBranch! }, commitStore.hasUncommitted);
  }
  function leanFinish() {
    if (leanEnabled) modalStore.runDrag({ op: 'merge', source: currentBranchName!, target: defaultBranch!, mode: 'no-ff' }, commitStore.hasUncommitted);
  }
</script>

<ToolbarMenu {dropdown} kind="flow">
  {#snippet trigger()}
    <ToolbarButton icon="git-branch" label={t('toolbar.branchMenu')} arrow onclick={openFlowDropdown} aria-haspopup="true" aria-expanded={dropdown.open} />
  {/snippet}
  <button class="flow-dropdown-item menu-row" onclick={() => { dropdown.close(); createBranchFromCurrent(); }}>
    {t('flow.newBranch')}
  </button>
  <button class="flow-dropdown-item menu-row" onclick={() => { dropdown.close(); createTagAtHead(); }}>
    {t('graph.newTag')}
  </button>
  <button class="flow-dropdown-item menu-row" onclick={() => { dropdown.close(); newWorktree(); }}>
    {t('flow.newWorktree')}
  </button>
  {#if leanEnabled}
    <div class="flow-dropdown-separator menu-line"></div>
    <button class="flow-dropdown-item menu-row" use:tooltip={ifCut(t('flow.leanSync', { current: currentBranchName ?? '', branch: defaultBranch ?? '' }))} onclick={() => { dropdown.close(); leanSync(); }}>
      <span class="flow-label">{t('flow.leanSync', { current: currentBranchName ?? '', branch: defaultBranch ?? '' })}</span>
    </button>
    <button class="flow-dropdown-item menu-row" use:tooltip={ifCut(t('flow.leanFinish', { current: currentBranchName ?? '', branch: defaultBranch ?? '' }))} onclick={() => { dropdown.close(); leanFinish(); }}>
      <span class="flow-label">{t('flow.leanFinish', { current: currentBranchName ?? '', branch: defaultBranch ?? '' })}</span>
    </button>
  {/if}
  <div class="flow-dropdown-separator menu-line"></div>
  {#if !flowStatus}
    <div class="flow-dropdown-item menu-row disabled">{t('common.loading')}</div>
  {:else if flowStatus.cli !== 'next'}
    <button class="flow-dropdown-item menu-row" onclick={() => { dropdown.close(); vscode.postMessage({ type: 'installGitFlow' }); }}>
      {t('flow.install')}
    </button>
  {:else if !flowStatus.initialized}
    <button class="flow-dropdown-item menu-row" onclick={() => { dropdown.close(); modalStore.openFlowInit(); }}>
      {t('flow.initialize')}
    </button>
  {:else}
    {#each flowMenu as item (item.label)}
      {#if item.children}
        {@const open = hovered === item.label || focused === item.label}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="flow-submenu-wrapper"
          onmouseenter={() => { hovered = item.label; }}
          onmouseleave={() => { hovered = null; }}
          onfocusin={() => { focused = item.label; }}
          onfocusout={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) focused = null; }}
        >
          <button class="flow-dropdown-item menu-row flow-submenu-trigger" aria-haspopup="menu" aria-expanded={open}>
            <span class="flow-label">{item.label}</span><i class="codicon codicon-chevron-right flow-submenu-arrow"></i>
          </button>
          {#if open}
            <div class="flow-submenu menu-surface motion-popup motion-to-left" out:leaveCopy>
              <div class="flow-submenu-list">
                {#each menuEntries(item.children) as child (child.label)}
                  <button class="flow-dropdown-item menu-row" use:tooltip={ifCut(child.label)} onclick={() => { dropdown.close(); child.action(); }}>
                    <span class="flow-label">{child.label}</span>
                  </button>
                {/each}
              </div>
            </div>
          {/if}
        </div>
      {:else}
        <button class="flow-dropdown-item menu-row" onclick={() => { dropdown.close(); item.action(); }}>{item.label}</button>
      {/if}
    {/each}
  {/if}
</ToolbarMenu>

<style>
  .flow-submenu-wrapper {
    position: relative;
  }

  .flow-label {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Scrolls inside the flyout, whose hover bridge sticks out of it. */
  .flow-submenu-list {
    max-height: min(40rem, calc(100vh - 16rem));
    overflow-y: auto;
  }

  .flow-submenu-arrow {
    margin-left: auto;
    padding-left: 1.2rem;
    font-size: var(--text-xs);
    opacity: 0.5;
  }

  .flow-submenu {
    position: absolute;
    /* The menu's padding and border, so its first row is in line with the trigger. */
    top: -0.5rem;
    right: 100%;
    margin-right: 0.7rem;
    width: max-content;
    max-width: min(32rem, 50vw);
    z-index: 101;
  }

  /* Transparent bridge spanning the gap between the trigger and the flyout
     (which opens to the left). Without it, the cursor crossing the
     margin briefly hovers neither element and the flyout
     snaps shut before the pointer reaches it. */
  .flow-submenu::after {
    content: '';
    position: absolute;
    top: 0;
    left: 100%;
    width: 1.2rem;
    height: 100%;
  }
</style>
