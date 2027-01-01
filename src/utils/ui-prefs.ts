// The diff and file-list view preferences kept across sessions. Shared by the
// extension host, which stores them in globalState, and the webview, which
// caches them in its own state. Must not import vscode.

import type { DiffMode, FileSortKey, FileViewMode, GraphColumnWidths, SavedUiPrefs } from '../git/types';

const DIFF_MODES: readonly DiffMode[] = ['inline', 'side-by-side'];
const FILE_VIEW_MODES: readonly FileViewMode[] = ['tree', 'list'];
const FILE_SORT_KEYS: readonly FileSortKey[] = ['path', 'name', 'status'];

export const DEFAULT_UI_PREFS: SavedUiPrefs = { diffMode: 'inline', fileViewMode: 'tree', fileSortKey: 'path', pipelineListWidth: 240, pipelineLogRatio: null, wrapLogLines: false, pipelineListFolded: false, hidePipelineRequests: false, followMessages: true, showFileLines: false, graphColumns: { author: null, hash: null, date: null } };

/** How narrow and wide the columns of the graph can be made. */
export const GRAPH_COLUMN_WIDTH = { min: 50, max: 400 } as const;

/** How narrow and wide the list of pipelines can be made. */
export const PIPELINE_LIST_WIDTH = { min: 220, max: 900 } as const;
/** How much of a run's view its log can take. */
export const PIPELINE_LOG_RATIO = { min: 0.2, max: 0.8 } as const;

function oneOf<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return allowed.find(a => a === value) ?? fallback;
}

function flagOf(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function widthOf(value: unknown, { min, max }: { min: number; max: number }, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.round(Math.min(max, Math.max(min, value)));
}

function ratioOf(value: unknown, { min, max }: { min: number; max: number }, fallback: number | null): number | null {
  if (value === null) return null;
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function columnsOf(value: unknown, base: GraphColumnWidths): GraphColumnWidths {
  if (typeof value !== 'object' || value === null) return base;
  const { author, hash, date } = value as Record<string, unknown>;
  const width = (saved: unknown) => (typeof saved === 'number' && Number.isFinite(saved) ? widthOf(saved, GRAPH_COLUMN_WIDTH, saved) : null);
  return { author: width(author), hash: width(hash), date: width(date) };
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
    pipelineListWidth: widthOf(s.pipelineListWidth, PIPELINE_LIST_WIDTH, base.pipelineListWidth),
    pipelineLogRatio: ratioOf(s.pipelineLogRatio, PIPELINE_LOG_RATIO, base.pipelineLogRatio),
    wrapLogLines: flagOf(s.wrapLogLines, base.wrapLogLines),
    pipelineListFolded: flagOf(s.pipelineListFolded, base.pipelineListFolded),
    hidePipelineRequests: flagOf(s.hidePipelineRequests, base.hidePipelineRequests),
    followMessages: flagOf(s.followMessages, base.followMessages),
    showFileLines: flagOf(s.showFileLines, base.showFileLines),
    graphColumns: columnsOf(s.graphColumns, base.graphColumns),
  };
}
