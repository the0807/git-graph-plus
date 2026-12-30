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

export class UiPrefs {
  diffMode = $state<DiffMode>(readPrefs().diffMode);
  fileViewMode = $state<FileViewMode>(readPrefs().fileViewMode);
  fileSortKey = $state<FileSortKey>(readPrefs().fileSortKey);
  pipelineListWidth = $state(readPrefs().pipelineListWidth);
  pipelineJobsWidth = $state(readPrefs().pipelineJobsWidth);
  pipelineListFolded = $state(readPrefs().pipelineListFolded);
  hidePipelineRequests = $state(readPrefs().hidePipelineRequests);
  followMessages = $state(readPrefs().followMessages);
  showFileLines = $state(readPrefs().showFileLines);

  setDiffMode(m: DiffMode): void {
    this.diffMode = m;
    writePrefs({ diffMode: m });
    getVsCodeApi().postMessage({ type: 'setUiPref', payload: { diffMode: m } });
  }

  setFileViewMode(m: FileViewMode): void {
    this.fileViewMode = m;
    writePrefs({ fileViewMode: m });
    getVsCodeApi().postMessage({ type: 'setUiPref', payload: { fileViewMode: m } });
  }

  setFileSortKey(k: FileSortKey): void {
    this.fileSortKey = k;
    writePrefs({ fileSortKey: k });
    getVsCodeApi().postMessage({ type: 'setUiPref', payload: { fileSortKey: k } });
  }

  setPipelineListWidth(width: number): void {
    this.pipelineListWidth = width;
    writePrefs({ pipelineListWidth: width });
    getVsCodeApi().postMessage({ type: 'setUiPref', payload: { pipelineListWidth: width } });
  }

  setPipelineJobsWidth(width: number): void {
    this.pipelineJobsWidth = width;
    writePrefs({ pipelineJobsWidth: width });
    getVsCodeApi().postMessage({ type: 'setUiPref', payload: { pipelineJobsWidth: width } });
  }

  setPipelineListFolded(folded: boolean): void {
    this.pipelineListFolded = folded;
    writePrefs({ pipelineListFolded: folded });
    getVsCodeApi().postMessage({ type: 'setUiPref', payload: { pipelineListFolded: folded } });
  }

  setHidePipelineRequests(hide: boolean): void {
    this.hidePipelineRequests = hide;
    writePrefs({ hidePipelineRequests: hide });
    getVsCodeApi().postMessage({ type: 'setUiPref', payload: { hidePipelineRequests: hide } });
  }

  setFollowMessages(follow: boolean): void {
    this.followMessages = follow;
    writePrefs({ followMessages: follow });
    getVsCodeApi().postMessage({ type: 'setUiPref', payload: { followMessages: follow } });
  }

  setShowFileLines(show: boolean): void {
    this.showFileLines = show;
    writePrefs({ showFileLines: show });
    getVsCodeApi().postMessage({ type: 'setUiPref', payload: { showFileLines: show } });
  }

  /** Hydrate state from extension globalState on panel open. Does NOT post back to avoid feedback loop. */
  hydrate(prefs: SavedUiPrefs): void {
    this.diffMode = prefs.diffMode;
    this.fileViewMode = prefs.fileViewMode;
    this.fileSortKey = prefs.fileSortKey;
    this.pipelineListWidth = prefs.pipelineListWidth;
    this.pipelineJobsWidth = prefs.pipelineJobsWidth;
    this.pipelineListFolded = prefs.pipelineListFolded;
    this.hidePipelineRequests = prefs.hidePipelineRequests;
    this.followMessages = prefs.followMessages;
    this.showFileLines = prefs.showFileLines;
    // Keep the getState session cache consistent with the hydrated values so a
    // later setter's readback doesn't start from stale/empty state.
    writePrefs(prefs);
  }

  /** Reset to defaults without persisting — for test isolation only. */
  reset(): void {
    ({
      diffMode: this.diffMode, fileViewMode: this.fileViewMode, fileSortKey: this.fileSortKey, pipelineListWidth: this.pipelineListWidth,
      pipelineJobsWidth: this.pipelineJobsWidth, pipelineListFolded: this.pipelineListFolded, hidePipelineRequests: this.hidePipelineRequests,
      followMessages: this.followMessages, showFileLines: this.showFileLines,
    } = DEFAULT_UI_PREFS);
  }
}

// Factory kept for tests (fresh instance per module reset); app uses the singleton.
export function createUiPrefs(): UiPrefs {
  return new UiPrefs();
}

export const uiPrefs = createUiPrefs();
