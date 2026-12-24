import type { MenuItem } from '../components/common/ContextMenu.svelte';
import { t } from './i18n/index.svelte';
import { MENU_SEPARATOR } from './menu';
import { modalStore } from './stores/modals.svelte';
import type { ReflogEntry } from './types';
import { getVsCodeApi } from './vscode-api';

/** The context menu of a reflog entry. */
export function buildReflogMenu(entry: ReflogEntry, showInGraph: (hash: string) => void): MenuItem[] {
  return [
    { label: t('reflog.showInGraph'), action: () => { showInGraph(entry.hash); } },
    MENU_SEPARATOR,
    // Recovering a lost commit usually means pinning a branch to it; the
    // modal itself is mounted in App, so it opens over the reflog view too.
    { label: t('graph.createBranchHere'), action: () => { modalStore.openCreateBranch(entry.hash); } },
    MENU_SEPARATOR,
    { label: t('reflog.resetTo', { selector: entry.selector }), action: () => { modalStore.openReset(entry.hash, 'hard'); } },
    MENU_SEPARATOR,
    { label: t('graph.checkoutCommit'), action: () => { modalStore.openCheckoutCommit(entry.hash, true); } },
    MENU_SEPARATOR,
    { label: t('graph.copySHA'), action: () => getVsCodeApi().postMessage({ type: 'copyToClipboard', payload: { text: entry.hash } }) },
  ];
}
