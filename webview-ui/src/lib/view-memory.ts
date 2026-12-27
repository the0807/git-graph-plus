import { commitStore } from './stores/commits.svelte';
import { graphViewStore, type GraphAnchor } from './stores/graph-view';
import { BOTTOM_PANEL_MAX_RATIO, BOTTOM_PANEL_MIN_RATIO, uiStore } from './stores/ui.svelte';
import { getVsCodeApi } from './vscode-api';

// What the user was looking at, in the webview's saved state: Orca unloads the
// tab whenever another one is shown, and VS Code reloads it with its window.

const VIEW_MODES = ['graph', 'pipelines', 'log', 'stats'] as const;

/** A deeper graph isn't loaded again on every return to the tab: it would
 *  take too long to show. As far as a jump loads (src/panels/graph-log.ts). */
const MAX_LIMIT = 10_000;

interface SavedView {
  mode: (typeof VIEW_MODES)[number];
  selected: string | null;
  /** The row at the top of the graph; null at its start. */
  anchor: GraphAnchor | null;
  /** The commits to load to have those two; null for the usual number. */
  limit: number | null;
  /** The share of the height that the details panel takes. */
  panelRatio: number;
}

/** What is saved but not shown again yet, as the graph isn't loaded. */
let pending: SavedView | null = null;
let written = '';

const savedState = () => (getVsCodeApi().getState() ?? {}) as Record<string, unknown>;

/** An earlier version may have saved it: each value is checked. */
function parse(value: unknown): SavedView | null {
  if (typeof value !== 'object' || value === null) return null;
  const { mode, selected, anchor, limit, panelRatio } = value as Record<string, unknown>;
  const { hash, offset } = (anchor ?? {}) as Record<string, unknown>;
  return {
    mode: VIEW_MODES.find(known => known === mode) ?? 'graph',
    selected: typeof selected === 'string' ? selected : null,
    anchor: typeof hash === 'string' && typeof offset === 'number' ? { hash, offset } : null,
    limit: typeof limit === 'number' && limit > 0 ? Math.min(limit, MAX_LIMIT) : null,
    panelRatio: typeof panelRatio === 'number'
      ? Math.max(BOTTOM_PANEL_MIN_RATIO, Math.min(BOTTOM_PANEL_MAX_RATIO, panelRatio)) : uiStore.bottomPanelRatio,
  };
}

/** Go back to the saved view, as the app starts. The rest waits for the first
 *  log (`resumeGraph`), which is to be `limit` commits long. */
export function resumeView(): { limit: number | null } {
  written = '';
  pending = parse(savedState().view);
  if (!pending) return { limit: null };
  uiStore.viewMode = pending.mode;
  uiStore.bottomPanelRatio = pending.panelRatio;
  return { limit: pending.limit };
}

/** Select and scroll to what was saved, as far as the first log has it. Call it
 *  before the graph draws that log, and before a jump asked for meanwhile. */
export function resumeGraph(): void {
  const view = pending;
  pending = null;
  if (!view) return;
  graphViewStore.anchor = view.anchor;
  if (view.selected && commitStore.getCommit(view.selected)) uiStore.selectCommit(view.selected);
}

/** Save the view. At every change and at once: the page goes without notice. */
export function rememberView(): void {
  const { viewMode: mode, selectedCommitHash: selected, bottomPanelRatio: panelRatio } = uiStore;
  const { anchor } = graphViewStore;
  const limit = selected || anchor ? commitStore.currentLimit || null : null;
  const view: SavedView = pending ? { ...pending, mode, panelRatio } : { mode, selected, anchor, limit, panelRatio };
  const text = JSON.stringify(view);
  if (text === written) return;
  written = text;
  getVsCodeApi().setState({ ...savedState(), view });
}
