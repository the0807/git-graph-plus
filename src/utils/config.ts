import { AVATAR_MODES, type AvatarMode, type CommitDetailsLayout, type CommitDetailsTab, type DateFormatSettings } from './setting-values';
import * as vscode from 'vscode';
import { normalizeInteractiveRebaseMode, type InteractiveRebaseMode } from '../git/classic-rebase';
import type { GraphStyle, LogOptions } from '../git/types';
import { DEFAULT_MODAL_DEFAULTS, resolveModalDefaults, type ModalDefaults } from './modal-defaults';
import { resolveGraphColors, resolveRoleColors, type GraphColorSettings } from '../git/graph-colors';

/** The extension's settings; with `scope`, as they apply to that resource. */
function cfg(scope?: vscode.ConfigurationScope): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration('gitGraphPlus', scope);
}

/** The longest timer Node keeps (2^31-1 ms, about 24.8 days); a longer one
 *  fires after 1ms instead, which would fail every git command at once. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * Reads the `gitGraphPlus.timeout` setting (in seconds) and returns the
 * equivalent in milliseconds for `GitService.setDefaultTimeout`. Falls back to
 * the 60s default when the value is missing or non-positive, and caps a huge
 * value (meant as "no limit") at the longest timer Node keeps.
 */
export function readTimeoutMs(): number {
  const seconds = cfg().get<number>('timeout', 60);
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    ? Math.min(seconds * 1000, MAX_TIMER_MS)
    : 60000;
}

/** Default number of commits loaded on the first graph render / refresh. */
const DEFAULT_INITIAL_COMMIT_COUNT = 200;
/** Default number of extra commits fetched each time "Load more" is clicked. */
const DEFAULT_LOAD_MORE_COMMIT_COUNT = 50;
/** Default for `gitGraphPlus.autoLoadHistory`: on, so scrolling loads history. */
const DEFAULT_AUTO_LOAD_HISTORY = true;

function readPositiveIntSetting(key: string, fallback: number): number {
  const raw = cfg().get<number>(key, fallback);
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : fallback;
}

/**
 * Reads `gitGraphPlus.initialCommitCount` — how many commits to load when the
 * graph first renders (and on refresh). Falls back to 200 when unset/invalid.
 */
export function readInitialCommitCount(): number {
  return readPositiveIntSetting('initialCommitCount', DEFAULT_INITIAL_COMMIT_COUNT);
}

/**
 * Reads `gitGraphPlus.loadMoreCommitCount` — how many additional commits each
 * "Load more" click fetches. Falls back to 50 when unset/invalid.
 */
export function readLoadMoreCommitCount(): number {
  return readPositiveIntSetting('loadMoreCommitCount', DEFAULT_LOAD_MORE_COMMIT_COUNT);
}

/**
 * Reads `gitGraphPlus.autoLoadHistory` — whether scrolling near the bottom of
 * the graph automatically fetches the next chunk (issue #61). Falls back to
 * the default (on) when unset or not a boolean.
 */
export function readAutoLoadHistory(): boolean {
  const raw = cfg().get<boolean>('autoLoadHistory', DEFAULT_AUTO_LOAD_HISTORY);
  return typeof raw === 'boolean' ? raw : DEFAULT_AUTO_LOAD_HISTORY;
}

/**
 * Reads `gitGraphPlus.commitDetails.defaultTab` — the tab the details panel
 * opens on when a commit is selected (issue #72). Anything but `'changes'`
 * falls back to the default, `'commit'`.
 */
export function readCommitDetailsDefaultTab(): CommitDetailsTab {
  const raw = cfg().get<string>('commitDetails.defaultTab', 'commit');
  return raw === 'changes' ? 'changes' : 'commit';
}

/**
 * Reads `gitGraphPlus.commitDetails.layout` (#135): `'tabs'` splits a commit's
 * details and changes into two tabs; `'combined'` shows the details beside the
 * changed files and opens a file's diff in the editor. Anything but
 * `'combined'` falls back to the default, `'tabs'`.
 */
export function readCommitDetailsLayout(): CommitDetailsLayout {
  const raw = cfg().get<string>('commitDetails.layout', 'tabs');
  return raw === 'combined' ? 'combined' : 'tabs';
}

/** gitGraphPlus.doubleClickCheckout.*: which graph double-clicks check out (both default on, #134). */
export function readDoubleClickCheckout(): { commitRow: boolean; refBadge: boolean } {
  const c = cfg();
  return {
    commitRow: c.get<boolean>('doubleClickCheckout.commitRow', true) !== false,
    refBadge: c.get<boolean>('doubleClickCheckout.refBadge', true) !== false,
  };
}

/** gitGraphPlus.renderMarkdownInGraph: inline Markdown in graph subjects (default on). */
export function readRenderMarkdownInGraph(): boolean {
  return cfg().get<boolean>('renderMarkdownInGraph', true) !== false;
}

/** gitGraphPlus.showSignatureStatus: show signature icons in the graph (default on). */
export function readShowSignatureStatus(): boolean {
  return cfg().get<boolean>('showSignatureStatus', true) !== false;
}

/** gitGraphPlus.showPipelineStatus: show CI pipeline icons in the graph (default on). */
export function readShowPipelineStatus(): boolean {
  return cfg().get<boolean>('showPipelineStatus', true) !== false;
}

/**
 * Reads `gitGraphPlus.showReflogCommits` - whether the graph also shows
 * commits only the HEAD/local-branch reflogs remember (issue #64). Off by
 * default; anything but a boolean `true` counts as off.
 */
export function readShowReflogCommits(): boolean {
  return cfg().get<boolean>('showReflogCommits', false) === true;
}

/**
 * Reads `gitGraphPlus.interactiveRebase.mode` — whether interactive rebase
 * opens the GUI editor (`ui`, default) or runs classic `git rebase -i` in the
 * integrated terminal (`classic`).
 */
export function readInteractiveRebaseMode(): InteractiveRebaseMode {
  return normalizeInteractiveRebaseMode(
    cfg().get<string>('interactiveRebase.mode', 'ui'),
  );
}

/** Line style used when drawing the commit graph. */
export type { GraphStyle };

/** Default value of `gitGraphPlus.graphStyle`. */
const DEFAULT_GRAPH_STYLE: GraphStyle = 'rounded';

/** Maps any raw setting value to a supported graph style (`rounded` fallback). */
function normalizeGraphStyle(value: unknown): GraphStyle {
  return value === 'angular' ? 'angular' : 'rounded';
}

/**
 * Reads `gitGraphPlus.graphStyle` — `rounded` (default) draws smooth curves,
 * `angular` draws straight lines with right-angled elbows. Falls back to
 * `rounded` when unset or invalid.
 */
export function readGraphStyle(): GraphStyle {
  return normalizeGraphStyle(
    cfg().get<string>('graphStyle', DEFAULT_GRAPH_STYLE),
  );
}

/**
 * Reads `gitGraphPlus.diffEncoding` for a repository — the encoding used to
 * decode diff/file content that is not valid UTF-8 (issue #101). `auto` (the
 * default) follows VS Code's `files.encoding` for that folder. The raw name is
 * returned; `GitService.setFallbackEncoding` maps it and ignores UTF-8 or
 * unsupported values.
 */
export function readDiffEncoding(repoPath: string): string {
  const scope = vscode.Uri.file(repoPath);
  const raw = cfg(scope).get<string>('diffEncoding', 'auto');
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value && value.toLowerCase() !== 'auto') return value;
  return vscode.workspace.getConfiguration('files', scope).get<string>('encoding', 'utf8') ?? 'utf8';
}

/**
 * Reads `gitGraphPlus.avatars`. Until the user sets it, the deprecated
 * `gitGraphPlus.showAvatars: false` it replaced still maps to `off`, so
 * people who had turned avatars off don't get them back on upgrade. An
 * unknown value falls back to the `online` default.
 */
export function readAvatarMode(): AvatarMode {
  const c = cfg();
  const scope = c.inspect<string>('avatars');
  const explicit = scope?.globalValue !== undefined
    || scope?.workspaceValue !== undefined
    || scope?.workspaceFolderValue !== undefined;
  if (!explicit && c.get<boolean>('showAvatars', true) === false) return 'off';
  const raw = c.get<string>('avatars', 'online');
  return AVATAR_MODES.includes(raw as AvatarMode) ? (raw as AvatarMode) : 'online';
}

/**
 * Reads `gitGraphPlus.dateType` (`absolute` | `relative`),
 * `gitGraphPlus.dateFormat` (`default` | `custom`, for absolute dates),
 * `gitGraphPlus.dateFormatPattern` (used when `custom`) and
 * `gitGraphPlus.dateLocale` (BCP 47 tag; empty = VS Code's default).
 * Unknown values fall back to `absolute` / `default`.
 */
export function readDateFormat(): DateFormatSettings {
  const config = cfg();
  const pattern = config.get<string>('dateFormatPattern', '');
  const locale = config.get<string>('dateLocale', '');
  return {
    type: config.get<string>('dateType', 'absolute') === 'relative' ? 'relative' : 'absolute',
    format: config.get<string>('dateFormat', 'default') === 'custom' ? 'custom' : 'default',
    pattern: typeof pattern === 'string' ? pattern.trim() : '',
    locale: typeof locale === 'string' ? locale.trim() : '',
  };
}

/**
 * Reads `gitGraphPlus.autoWriteCommitGraph` — whether the graph may write the
 * repository's commit-graph file in the background so large histories load
 * fast. On unless explicitly turned off.
 */
export function readAutoWriteCommitGraph(): boolean {
  return cfg().get<boolean>('autoWriteCommitGraph', true) !== false;
}

/** gitGraphPlus.autoRefresh: refresh the graph and sidebar on repository changes (default on). */
export function readAutoRefresh(): boolean {
  return cfg().get<boolean>('autoRefresh', true) !== false;
}

type GraphSortOrder = NonNullable<LogOptions['sortOrder']>;

/** gitGraphPlus.graphSortOrder: commit order in the graph (default topological). */
export function readGraphSortOrder(): GraphSortOrder {
  const raw = cfg().get<string>('graphSortOrder', 'topological');
  return raw === 'author-date' || raw === 'date' ? raw : 'topological';
}

/** gitGraphPlus.branchBadgeBarThickness, as the badge bar width in px. */
export function readBranchBadgeBarWidth(): number {
  const level = cfg().get<string>('branchBadgeBarThickness', 'thin');
  return level === 'thick' ? 8 : level === 'medium' ? 6 : 4;
}

/** VS Code's own `editor.tabSize`: how wide a tab is drawn in a diff. */
export function readEditorTabSize(): number {
  const size = vscode.workspace.getConfiguration('editor').get<unknown>('tabSize', 4);
  return typeof size === 'number' && Number.isInteger(size) && size > 0 ? size : 4;
}

/** Raw gitGraphPlus.branchColors rules (validated by compileBranchColorRules). */
export function readBranchColorsSetting(): unknown {
  return cfg().get('branchColors');
}

/**
 * The graph palette (a valid custom gitGraphPlus.graphColors, else
 * gitGraphPlus.graphColorScheme's) and the scheme's role colors.
 */
export function readGraphColorSettings(): GraphColorSettings {
  const c = cfg();
  const scheme = c.get('graphColorScheme');
  return { colors: resolveGraphColors(c.get('graphColors'), scheme), roles: resolveRoleColors(scheme) };
}

/** The raw settings commit-message link rules are built from. */
export function readCommitLinkSettings(): { custom: unknown; autoDetect: boolean; forgeHosts: unknown; remote: string } {
  const c = cfg();
  return {
    custom: c.get('commitMessageLinks'),
    autoDetect: c.get<boolean>('autoDetectRepoLinks', true) !== false,
    forgeHosts: c.get('repoLinkHosts'),
    remote: c.get<string>('repoLinkRemote', ''),
  };
}

/** gitGraphPlus.locale: a locale id, or 'auto' to follow VS Code. */
export function readLocaleSetting(): string {
  return cfg().get<string>('locale', 'auto');
}

/** gitGraphPlus.defaults.*: the initial choices of each modal. */
export function readModalDefaults(): ModalDefaults {
  const c = cfg();
  const out: Record<string, Record<string, unknown>> = {};
  for (const [section, fields] of Object.entries(DEFAULT_MODAL_DEFAULTS)) {
    out[section] = {};
    for (const [key, fallback] of Object.entries(fields as Record<string, unknown>)) {
      out[section][key] = c.get(`defaults.${section}.${key}`, fallback);
    }
  }
  return resolveModalDefaults(out);
}
