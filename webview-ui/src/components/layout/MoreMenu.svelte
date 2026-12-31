<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { Dropdown } from '../../lib/utils/dropdown.svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import ToolbarButton from './ToolbarButton.svelte';
  import ToolbarMenu from './ToolbarMenu.svelte';

  // Less-frequent actions and settings share one menu so the toolbar stays
  // compact. Its button stays enabled while an operation runs: only the items
  // that run git commands are disabled.

  interface Props {
    onRefresh: () => void;
  }
  let { onRefresh }: Props = $props();

  const vscode = getVsCodeApi();
  const dropdown = new Dropdown();
</script>

{#snippet item(icon: string, label: string, onPick: () => void, runsGit = true)}
  {@const disabled = runsGit && uiStore.operating !== null}
  <button class="flow-dropdown-item menu-row" class:disabled {disabled} role="menuitem" onclick={() => { dropdown.close(); onPick(); }}>
    <i class="codicon codicon-{icon}"></i>{label}
  </button>
{/snippet}

<ToolbarMenu {dropdown} kind="more">
  {#snippet trigger()}
    <ToolbarButton icon="menu" label={t('toolbar.moreMenu')} operation="refresh" alwaysEnabled onclick={dropdown.toggle} aria-haspopup="menu" aria-expanded={dropdown.open} />
  {/snippet}
  {@render item('refresh', t('toolbar.refresh'), onRefresh)}
  {@render item('discard', t('undo.title'), () => modalStore.openUndo())}
  {@render item('clear-all', t('toolbar.cleanUpBranches'), () => modalStore.openCleanUpBranches())}
  <div class="flow-dropdown-separator menu-line" role="separator"></div>
  {@render item('cloud', t('toolbar.manageRemotes'), () => modalStore.openManageRemotes())}
  {@render item('account', t('toolbar.userDetails'), () => modalStore.openUserDetails())}
  {@render item('settings-gear', t('toolbar.settings'), () => vscode.postMessage({ type: 'openExtensionSettings' }), false)}
</ToolbarMenu>
