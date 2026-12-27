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

<ToolbarMenu {dropdown} kind="more">
  {#snippet trigger()}
    <ToolbarButton icon="menu" label={t('toolbar.moreMenu')} operation="refresh" alwaysEnabled onclick={dropdown.toggle} aria-haspopup="menu" aria-expanded={dropdown.open} />
  {/snippet}
  <button
    class="flow-dropdown-item menu-row"
    class:disabled={uiStore.operating !== null}
    disabled={uiStore.operating !== null}
    role="menuitem"
    onclick={() => { dropdown.close(); onRefresh(); }}
  >
    <i class="codicon codicon-refresh"></i>{t('toolbar.refresh')}
  </button>
  <button
    class="flow-dropdown-item menu-row"
    class:disabled={uiStore.operating !== null}
    disabled={uiStore.operating !== null}
    role="menuitem"
    onclick={() => { dropdown.close(); modalStore.openUndo(); }}
  >
    <i class="codicon codicon-discard"></i>{t('undo.title')}
  </button>
  <button
    class="flow-dropdown-item menu-row"
    class:disabled={uiStore.operating !== null}
    disabled={uiStore.operating !== null}
    role="menuitem"
    onclick={() => { dropdown.close(); modalStore.openCleanUpBranches(); }}
  >
    <i class="codicon codicon-clear-all"></i>{t('toolbar.cleanUpBranches')}
  </button>
  <div class="flow-dropdown-separator menu-line" role="separator"></div>
  <button
    class="flow-dropdown-item menu-row"
    class:disabled={uiStore.operating !== null}
    disabled={uiStore.operating !== null}
    role="menuitem"
    onclick={() => { dropdown.close(); modalStore.openManageRemotes(); }}
  >
    <i class="codicon codicon-cloud"></i>{t('toolbar.manageRemotes')}
  </button>
  <button
    class="flow-dropdown-item menu-row"
    class:disabled={uiStore.operating !== null}
    disabled={uiStore.operating !== null}
    role="menuitem"
    onclick={() => { dropdown.close(); modalStore.openUserDetails(); }}
  >
    <i class="codicon codicon-account"></i>{t('toolbar.userDetails')}
  </button>
  <button
    class="flow-dropdown-item menu-row"
    role="menuitem"
    onclick={() => { dropdown.close(); vscode.postMessage({ type: 'openExtensionSettings' }); }}
  >
    <i class="codicon codicon-settings-gear"></i>{t('toolbar.settings')}
  </button>
</ToolbarMenu>
