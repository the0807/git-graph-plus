// The diff and file-list view preferences kept across sessions. Shared by the
// extension host, which stores them in globalState, and the webview, which
// caches them in its own state. Must not import vscode.

import type { DiffMode, FileSortKey, FileViewMode, SavedUiPrefs } from '../git/types';

const DIFF_MODES: readonly DiffMode[] = ['inline', 'side-by-side'];
const FILE_VIEW_MODES: readonly FileViewMode[] = ['tree', 'list'];
const FILE_SORT_KEYS: readonly FileSortKey[] = ['path', 'name', 'status'];

export const DEFAULT_UI_PREFS: SavedUiPrefs = { diffMode: 'inline', fileViewMode: 'tree', fileSortKey: 'path', pipelineListWidth: 380, pipelineListFolded: false, hidePipelineRequests: false };

/** How narrow and wide the list of pipelines can be made. */
export const PIPELINE_LIST_WIDTH = { min: 240, max: 900 } as const;

function oneOf<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return allowed.find(a => a === value) ?? fallback;
}

function flagOf(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function widthOf(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.round(Math.min(PIPELINE_LIST_WIDTH.max, Math.max(PIPELINE_LIST_WIDTH.min, value)));
}

/**
 * Saved preferences from untyped storage (or a webview message): each known
 * value is kept, a missing or unknown one (an older or edited store) falls back
 * to `base`, and other keys are dropped.
 */
export function resolveUiPrefs(stored: unknown, base: SavedUiPrefs = DEFAULT_UI_PREFS): SavedUiPrefs {
  const s = typeof stored === 'object' && stored !== null ? stored as Record<string, unknown> : {};
  return {
    diffMode: oneOf(DIFF_MODES, s.diffMode, base.diffMode),
    fileViewMode: oneOf(FILE_VIEW_MODES, s.fileViewMode, base.fileViewMode),
    fileSortKey: oneOf(FILE_SORT_KEYS, s.fileSortKey, base.fileSortKey),
    pipelineListWidth: widthOf(s.pipelineListWidth, base.pipelineListWidth),
    pipelineListFolded: flagOf(s.pipelineListFolded, base.pipelineListFolded),
    hidePipelineRequests: flagOf(s.hidePipelineRequests, base.hidePipelineRequests),
  };
}
