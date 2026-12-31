import { beforeEach, afterEach, vi } from 'vitest';
import { LogReceiver, type SentMessage } from '../../utils/log-transfer';
import { panelStorage } from '../panel-storage';
import { MainPanel } from '../MainPanel';
import { setHostActions } from '../../host/host-actions';
import { vscodeHostActions } from '../../host/vscode-host-actions';
import { H } from './MainPanel.mocks';

setHostActions(vscodeHostActions);

// Every MainPanel test file declares the same vi.mock calls (see
// MainPanel.mocks.ts) and then uses these.

export const extUri = { fsPath: '/ext' } as unknown as import('vscode').Uri;

export function posted() {
  const logs = new LogReceiver();
  return H.panel!.webview.postMessage.mock.calls.map(c => logs.unpack(c[0] as SentMessage)) as Array<{ type: string; payload?: Record<string, unknown> }>;
}
export function postedOfType(type: string) {
  return posted().filter(m => m.type === type);
}
export async function dispatch(msg: unknown) {
  await H.messageHandler!(msg);
}

/** A fresh panel on /repo for every test, with the fakes reset. */
export function useMainPanelHarness(): void {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset default git behaviour after clearAllMocks wiped implementations.
    for (const k of Object.keys(H.git)) H.git[k].mockReset();
    H.git.log.mockResolvedValue([]);
    H.git.logPinnedCommit.mockResolvedValue([]);
    H.git.logPosition.mockResolvedValue(null);
    H.git.searchByHash.mockResolvedValue(null);
    H.git.branches.mockResolvedValue([]);
    H.git.tags.mockResolvedValue([]);
    H.git.remotes.mockResolvedValue([{ name: 'origin' }]);
    H.git.preferredRemote.mockResolvedValue(null);
    H.git.stashList.mockResolvedValue([]);
    H.git.worktreeList.mockResolvedValue([]);
    H.git.bisectStatus.mockResolvedValue(null);
    H.git.getOperationState.mockResolvedValue({ type: null });
    H.git.getConflictFiles.mockResolvedValue([]);
    H.git.getRemoteUrl.mockResolvedValue('');
    H.git.getRemoteWebSourceUrl.mockResolvedValue('');
    H.git.getReflog.mockResolvedValue({ entries: [], hasMore: false });
    H.git.stats.mockResolvedValue({ byAuthor: [], byWeekdayHour: [] });
    H.git.showCommitDiff.mockResolvedValue([]);
    H.git.openExternalDiff.mockResolvedValue('launched');
    H.git.fileExistsAtRef.mockResolvedValue(true);
    H.git.getEmptyTreeRef.mockResolvedValue('4b825dc642cb6eb9a060e54bf8d69288fbee4904');
    H.git.lfsLsFiles.mockResolvedValue([]);
    H.git.lfsLocks.mockResolvedValue([]);
    H.git.tagsOnRemotes.mockResolvedValue({ compared: [], remotes: [] });
    H.git.uncommittedRow.mockResolvedValue(null);
    H.git.diffFiles.mockResolvedValue([]);
    H.git.diffCommits.mockResolvedValue([]);
    H.git.diffCommitToWorking.mockResolvedValue([]);
    H.git.ensureCommitGraph.mockResolvedValue('up-to-date');
    H.git.fetch.mockResolvedValue({ keptTags: [] });
    H.git.stashTop.mockResolvedValue(null);
    H.git.existingRefs.mockImplementation(async (refs: string[]) => refs);
    H.git.commitHashes.mockImplementation(async (refs: string[]) => refs);
    H.repos = [{ path: '/repo', name: 'repo', type: 'root' }];
    // Graph view state is saved on dispose and restored by the next panel; reset
    // it so one test's Simplify/collapse doesn't leak into the next.
    // The filters, the queued modal, reveal and conflicts, the sidebar hook and
    // the avatar cache are static too, and dispose() writes the panel's current
    // filters back into them.
    Object.assign(MainPanel as unknown as Record<string, unknown>, {
      savedGraph: { simplify: false, collapsedMerges: [] },
      onSidebarRefresh: null,
      onRefsUnread: null,
    });
    Object.assign(panelStorage, { avatarCache: null });
    H.config = {};
    H.configScopes = {};
    H.gitApiRepos = [];
    (MainPanel as unknown as { currentPanel: unknown }).currentPanel = undefined;
    MainPanel.createOrShow(extUri, '/repo');
  });

  afterEach(() => {
    (MainPanel.currentPanel as unknown as { dispose?: () => void } | undefined)?.dispose?.();
    (MainPanel as unknown as { currentPanel: unknown }).currentPanel = undefined;
  });
}
