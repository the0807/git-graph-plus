import { getVsCodeApi } from '../vscode-api';

import type { DiffMode, FileSortKey, FileViewMode, SavedUiPrefs } from '../types';
import { DEFAULT_UI_PREFS, resolveUiPrefs } from '../../../../src/utils/ui-prefs';

// Read/merge/write the `uiPrefs` slice of vscode webview state without
// disturbing any other keys other stores may own. What getState returns was
// saved by an earlier version or session, so each value is checked.
function readPrefs(): SavedUiPrefs {
  try {
    const s = getVsCodeApi().getState() as Record<string, unknown> | undefined;
    return resolveUiPrefs(s?.uiPrefs);
  } catch {
    return DEFAULT_UI_PREFS;
  }
}

function writePrefs(patch: Partial<SavedUiPrefs>): void {
  const api = getVsCodeApi();
  const s = (api.getState() as Record<string, unknown> | undefined) ?? {};
  api.setState({ ...s, uiPrefs: { ...readPrefs(), ...patch } });
}

export class UiPrefs implements SavedUiPrefs {
  diffMode = $state<DiffMode>(readPrefs().diffMode);
  fileViewMode = $state<FileViewMode>(readPrefs().fileViewMode);
  fileSortKey = $state<FileSortKey>(readPrefs().fileSortKey);
  pipelineListWidth = $state(readPrefs().pipelineListWidth);
  pipelineLogRatio = $state(readPrefs().pipelineLogRatio);
  wrapLogLines = $state(readPrefs().wrapLogLines);
  pipelineListFolded = $state(readPrefs().pipelineListFolded);
  hidePipelineRequests = $state(readPrefs().hidePipelineRequests);
  followMessages = $state(readPrefs().followMessages);
  showFileLines = $state(readPrefs().showFileLines);
  graphColumns = $state.raw(readPrefs().graphColumns);

  /** Change some of them, here and for the next session. */
  set(change: Partial<SavedUiPrefs>): void {
    Object.assign(this, change);
    writePrefs(change);
    getVsCodeApi().postMessage({ type: 'setUiPref', payload: change });
  }

  /** Hydrate state from extension globalState on panel open. Does NOT post back to avoid feedback loop. */
  hydrate(prefs: SavedUiPrefs): void {
    Object.assign(this, prefs);
    // Keep the getState session cache consistent with the hydrated values so a
    // later setter's readback doesn't start from stale/empty state.
    writePrefs(prefs);
  }

  /** Reset to defaults without persisting — for test isolation only. */
  reset(): void {
    Object.assign(this, DEFAULT_UI_PREFS);
  }
}

// Factory kept for tests (fresh instance per module reset); app uses the singleton.
export function createUiPrefs(): UiPrefs {
  return new UiPrefs();
}

export const uiPrefs = createUiPrefs();
