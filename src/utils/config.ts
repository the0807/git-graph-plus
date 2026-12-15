import * as vscode from 'vscode';
import { normalizeInteractiveRebaseMode, type InteractiveRebaseMode } from '../git/classic-rebase';
import type { GraphStyle, LogOptions } from '../git/types';
import type { ModalDefaults } from './message-bus';
import { resolveGraphColors } from '../git/graph-colors';

function cfg(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration('gitGraphPlus');
}

/**
 * Reads the `gitGraphPlus.timeout` setting (in seconds) and returns the
 * equivalent in milliseconds for `GitService.setDefaultTimeout`. Falls back to
 * the 60s default when the value is missing or non-positive.
 */
export function readTimeoutMs(): number {
  const seconds = vscode.workspace.getConfiguration('gitGraphPlus').get<number>('timeout', 60);
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60000;
}

/** Default number of commits loaded on the first graph render / refresh. */
export const DEFAULT_INITIAL_COMMIT_COUNT = 200;
/** Default number of extra commits fetched each time "Load more" is clicked. */
export const DEFAULT_LOAD_MORE_COMMIT_COUNT = 50;
/** Default for `gitGraphPlus.autoLoadHistory`: on, so scrolling loads history. */
export const DEFAULT_AUTO_LOAD_HISTORY = true;

function readPositiveIntSetting(key: string, fallback: number): number {
  const raw = vscode.workspace.getConfiguration('gitGraphPlus').get<number>(key, fallback);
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
  const raw = vscode.workspace
    .getConfiguration('gitGraphPlus')
    .get<boolean>('autoLoadHistory', DEFAULT_AUTO_LOAD_HISTORY);
  return typeof raw === 'boolean' ? raw : DEFAULT_AUTO_LOAD_HISTORY;
}

export type CommitDetailsTab = 'commit' | 'changes';

/**
 * Reads `gitGraphPlus.commitDetails.defaultTab` — the tab the details panel
 * opens on when a commit is selected (issue #72). Anything but `'changes'`
 * falls back to the default, `'commit'`.
 */
export function readCommitDetailsDefaultTab(): CommitDetailsTab {
  const raw = vscode.workspace.getConfiguration('gitGraphPlus').get<string>('commitDetails.defaultTab', 'commit');
  return raw === 'changes' ? 'changes' : 'commit';
}

/**
 * Reads `gitGraphPlus.showReflogCommits` — whether the graph also shows
 * commits only the HEAD/local-branch reflogs remember (issue #64). Off by
 * default; anything but a boolean `true` counts as off.
 */
/** gitGraphPlus.doubleClickCheckout.*: which graph double-clicks check out (both default on, #134). */
export function readDoubleClickCheckout(): { commitRow: boolean; refBadge: boolean } {
  const cfg = vscode.workspace.getConfiguration('gitGraphPlus');
  return {
    commitRow: cfg.get<boolean>('doubleClickCheckout.commitRow', true) !== false,
    refBadge: cfg.get<boolean>('doubleClickCheckout.refBadge', true) !== false,
  };
}

/** gitGraphPlus.renderMarkdownInGraph: inline Markdown in graph subjects (default on). */
export function readRenderMarkdownInGraph(): boolean {
  return vscode.workspace.getConfiguration('gitGraphPlus').get<boolean>('renderMarkdownInGraph', true) !== false;
}

/** gitGraphPlus.showSignatureStatus: show signature icons in the graph (default on). */
export function readShowSignatureStatus(): boolean {
  return vscode.workspace.getConfiguration('gitGraphPlus').get<boolean>('showSignatureStatus', true) !== false;
}

export function readShowReflogCommits(): boolean {
  return vscode.workspace.getConfiguration('gitGraphPlus').get<boolean>('showReflogCommits', false) === true;
}

/**
 * Reads `gitGraphPlus.interactiveRebase.mode` — whether interactive rebase
 * opens the GUI editor (`ui`, default) or runs classic `git rebase -i` in the
 * integrated terminal (`classic`).
 */
export function readInteractiveRebaseMode(): InteractiveRebaseMode {
  return normalizeInteractiveRebaseMode(
    vscode.workspace.getConfiguration('gitGraphPlus').get<string>('interactiveRebase.mode', 'ui'),
  );
}

/** Line style used when drawing the commit graph. */
export type { GraphStyle };

/** Default value of `gitGraphPlus.graphStyle`. */
export const DEFAULT_GRAPH_STYLE: GraphStyle = 'rounded';

/** Maps any raw setting value to a supported graph style (`rounded` fallback). */
export function normalizeGraphStyle(value: unknown): GraphStyle {
  return value === 'angular' ? 'angular' : 'rounded';
}

/**
 * Reads `gitGraphPlus.graphStyle` — `rounded` (default) draws smooth curves,
 * `angular` draws straight lines with right-angled elbows. Falls back to
 * `rounded` when unset or invalid.
 */
export function readGraphStyle(): GraphStyle {
  return normalizeGraphStyle(
    vscode.workspace.getConfiguration('gitGraphPlus').get<string>('graphStyle', DEFAULT_GRAPH_STYLE),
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
  const raw = vscode.workspace.getConfiguration('gitGraphPlus', scope).get<string>('diffEncoding', 'auto');
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value && value.toLowerCase() !== 'auto') return value;
  return vscode.workspace.getConfiguration('files', scope).get<string>('encoding', 'utf8') ?? 'utf8';
}

/** Where author/committer avatars come from: fetched from Gravatar/GitHub,
 *  generated locally with no network access, or not shown at all. */
export type AvatarMode = 'online' | 'local' | 'off';
const AVATAR_MODES: readonly AvatarMode[] = ['online', 'local', 'off'];

/**
 * Reads `gitGraphPlus.avatars`. Until the user sets it, the deprecated
 * `gitGraphPlus.showAvatars: false` it replaced still maps to `off`, so
 * people who had turned avatars off don't get them back on upgrade. An
 * unknown value falls back to the `online` default.
 */
export function readAvatarMode(): AvatarMode {
  const cfg = vscode.workspace.getConfiguration('gitGraphPlus');
  const scope = cfg.inspect<string>('avatars');
  const explicit = scope?.globalValue !== undefined
    || scope?.workspaceValue !== undefined
    || scope?.workspaceFolderValue !== undefined;
  if (!explicit && cfg.get<boolean>('showAvatars', true) === false) return 'off';
  const raw = cfg.get<string>('avatars', 'online');
  return AVATAR_MODES.includes(raw as AvatarMode) ? (raw as AvatarMode) : 'online';
}

/** Commit dates shown as absolute date/time or relative time (issue #125). */
export type DateType = 'absolute' | 'relative';
/** For absolute dates: the locale's own format, or a custom pattern. */
export type DateFormat = 'default' | 'custom';

export interface DateFormatSettings {
  type: DateType;
  format: DateFormat;
  pattern: string;
  locale: string;
}

/**
 * Reads `gitGraphPlus.dateType` (`absolute` | `relative`),
 * `gitGraphPlus.dateFormat` (`default` | `custom`, for absolute dates),
 * `gitGraphPlus.dateFormatPattern` (used when `custom`) and
 * `gitGraphPlus.dateLocale` (BCP 47 tag; empty = VS Code's default).
 * Unknown values fall back to `absolute` / `default`.
 */
export function readDateFormat(): DateFormatSettings {
  const config = vscode.workspace.getConfiguration('gitGraphPlus');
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
  return vscode.workspace.getConfiguration('gitGraphPlus').get<boolean>('autoWriteCommitGraph', true) !== false;
}

/** gitGraphPlus.autoRefresh: refresh the graph and sidebar on repository changes (default on). */
export function readAutoRefresh(): boolean {
  return cfg().get<boolean>('autoRefresh', true) !== false;
}

export type GraphSortOrder = NonNullable<LogOptions['sortOrder']>;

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

/** Raw gitGraphPlus.branchColors rules (validated by compileBranchColorRules). */
export function readBranchColorsSetting(): unknown {
  return cfg().get('branchColors');
}

/** gitGraphPlus.graphColors, validated (falls back to the default palette). */
export function readGraphColors(): string[] {
  return resolveGraphColors(cfg().get('graphColors'));
}

/** The raw settings commit-message link rules are built from. */
export function readCommitLinkSettings(): { custom: unknown; autoDetect: boolean; forgeHosts: unknown } {
  const c = cfg();
  return {
    custom: c.get('commitMessageLinks'),
    autoDetect: c.get<boolean>('autoDetectRepoLinks', true) !== false,
    forgeHosts: c.get('repoLinkHosts'),
  };
}

/** gitGraphPlus.locale: a locale id, or 'auto' to follow VS Code. */
export function readLocaleSetting(): string {
  return cfg().get<string>('locale', 'auto');
}

/** gitGraphPlus.defaults.*: the initial choices of each modal. */
export function readModalDefaults(): ModalDefaults {
  const c = cfg();
  const g = <T>(key: string, fallback: T): T => c.get<T>(`defaults.${key}`, fallback);
  return {
    push: { force: g('push.force', 'none'), setUpstream: g('push.setUpstream', true), allTags: g('push.allTags', false) },
    pull: { rebase: g('pull.rebase', true), stash: g('pull.stash', false) },
    fetch: { allRemotes: g('fetch.allRemotes', false) },
    merge: { mode: g('merge.mode', 'default'), pushAfter: g('merge.pushAfter', false), deleteSource: g('merge.deleteSource', false) },
    rebase: { autostash: g('rebase.autostash', false), pushAfter: g('rebase.pushAfter', false) },
    amend: { keepMessage: g('amend.keepMessage', true), resetDate: g('amend.resetDate', false), resetAuthor: g('amend.resetAuthor', false), only: g('amend.only', false), pushAfter: g('amend.pushAfter', false) },
    checkout: { dirty: g('checkout.dirty', 'keep') },
    checkoutRemote: { dirty: g('checkoutRemote.dirty', 'keep') },
    createBranch: { checkout: g('createBranch.checkout', true), publish: g('createBranch.publish', false) },
    createTag: { push: g('createTag.push', true) },
    cherryPick: { noCommit: g('cherryPick.noCommit', false), pushAfter: g('cherryPick.pushAfter', false) },
    revert: { noCommit: g('revert.noCommit', false), pushAfter: g('revert.pushAfter', false) },
    reset: { mode: g('reset.mode', 'mixed') },
    stashSave: { includeUntracked: g('stashSave.includeUntracked', true), keepIndex: g('stashSave.keepIndex', false) },
    deleteBranch: { force: g('deleteBranch.force', false), deleteRemote: g('deleteBranch.deleteRemote', false) },
    deleteTag: { deleteRemote: g('deleteTag.deleteRemote', false) },
    removeWorktree: { deleteBranch: g('removeWorktree.deleteBranch', false) },
  } as ModalDefaults;
}
