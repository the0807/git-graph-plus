import { getVsCodeApi } from '../vscode-api';

type DiffMode = 'inline' | 'side-by-side';
type FileViewMode = 'tree' | 'list';
type FileSortKey = 'path' | 'name' | 'status';

interface PersistedPrefs {
  diffMode?: DiffMode;
  fileViewMode?: FileViewMode;
  fileSortKey?: FileSortKey;
}

// Read/merge/write the `uiPrefs` slice of vscode webview state without
// disturbing any other keys other stores may own.
function readPrefs(): PersistedPrefs {
  try {
    const s = getVsCodeApi().getState() as Record<string, unknown> | undefined;
    return (s?.uiPrefs as PersistedPrefs) ?? {};
  } catch {
    return {};
  }
}

function writePrefs(patch: PersistedPrefs): void {
  const api = getVsCodeApi();
  const s = (api.getState() as Record<string, unknown> | undefined) ?? {};
  api.setState({ ...s, uiPrefs: { ...(s.uiPrefs as PersistedPrefs ?? {}), ...patch } });
}

export class UiPrefs {
  diffMode = $state<DiffMode>(readPrefs().diffMode ?? 'inline');
  fileViewMode = $state<FileViewMode>(readPrefs().fileViewMode ?? 'tree');
  fileSortKey = $state<FileSortKey>(readPrefs().fileSortKey ?? 'path');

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

  /** Hydrate state from extension globalState on panel open. Does NOT post back to avoid feedback loop. */
  hydrate(prefs: { diffMode: DiffMode; fileViewMode: FileViewMode; fileSortKey?: FileSortKey }): void {
    this.diffMode = prefs.diffMode;
    this.fileViewMode = prefs.fileViewMode;
    this.fileSortKey = prefs.fileSortKey ?? 'path';
    // Keep the getState session cache consistent with the hydrated values so a
    // later setter's readback doesn't start from stale/empty state.
    writePrefs({ ...prefs, fileSortKey: this.fileSortKey });
  }

  /** Reset to defaults without persisting — for test isolation only. */
  reset(): void {
    this.diffMode = 'inline';
    this.fileViewMode = 'tree';
    this.fileSortKey = 'path';
  }
}

// Factory kept for tests (fresh instance per module reset); app uses the singleton.
export function createUiPrefs(): UiPrefs {
  return new UiPrefs();
}

export const uiPrefs = createUiPrefs();
