import { modalStore } from './stores/modals.svelte';
import { uiStore } from './stores/ui.svelte';
import { isShortcutKey } from './utils/shortcut-key';

/** The keys that work anywhere in the app. */
export function handleAppShortcut(e: KeyboardEvent, refresh: () => void): void {
  // An open modal owns the keyboard: Ctrl+F would move focus behind it,
  // Ctrl+1 to 4 would switch the view under it.
  const ctrl = (e.ctrlKey || e.metaKey) && !e.defaultPrevented && !modalStore.anyOpen;

  if (ctrl && isShortcutKey(e, '1')) { e.preventDefault(); uiStore.viewMode = 'graph'; }
  if (ctrl && isShortcutKey(e, '2')) { e.preventDefault(); uiStore.viewMode = 'pipelines'; }
  if (ctrl && isShortcutKey(e, '3')) { e.preventDefault(); uiStore.viewMode = 'log'; }
  if (ctrl && isShortcutKey(e, '4')) { e.preventDefault(); uiStore.viewMode = 'stats'; }

  if (ctrl && isShortcutKey(e, 'f') && (uiStore.viewMode === 'graph' || uiStore.viewMode === 'pipelines')) {
    e.preventDefault();
    const searchInput = document.querySelector<HTMLInputElement>('.search-input');
    searchInput?.focus();
  }

  if (ctrl && isShortcutKey(e, 'r')) {
    e.preventDefault();
    // As the toolbar's Refresh button: not while a fetch, pull or push runs,
    // whose spinner and disabled buttons the refresh would take over.
    if (!uiStore.operating) refresh();
  }

  // A file selected in the commit-details panel takes the first Esc: deselect
  // it and leave the panel open. The next Esc (no file selected) closes it.
  if (e.key === 'Escape' && !e.defaultPrevented && !modalStore.anyOpen && !uiStore.multiSelectArmed && uiStore.showBottomPanel && uiStore.commitFileSelected) {
    e.preventDefault();
    uiStore.requestClearCommitFileSelection();
    return;
  }

  // Multi-select Esc is handled in CommitGraph (1st Esc closes the panel, 2nd clears the selection).
  if (e.key === 'Escape' && !e.defaultPrevented && !modalStore.anyOpen && !uiStore.multiSelectArmed && uiStore.showBottomPanel && (uiStore.selectedCommitHash || uiStore.comparing)) {
    e.preventDefault();
    if (uiStore.commitDetailFullscreen) {
      uiStore.commitDetailFullscreen = false;
    } else {
      // selectCommit(null) clears the whole selection (incl. selectedCommitHashes
      // and compare state) so the row highlight is fully removed.
      uiStore.selectCommit(null);
      uiStore.showBottomPanel = false;
    }
  }
}
