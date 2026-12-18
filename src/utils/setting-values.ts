// Values of the settings the webview receives, shared by the extension host,
// which reads and validates them, and the webview. Must not import vscode.

/** Where author/committer avatars come from: fetched from Gravatar/GitHub,
 *  generated locally with no network access, or not shown at all. */
export type AvatarMode = 'online' | 'local' | 'off';
export const AVATAR_MODES: readonly AvatarMode[] = ['online', 'local', 'off'];

/** The tab the commit details panel opens on (issue #72). */
export type CommitDetailsTab = 'commit' | 'changes';
/** The commit details panel as two tabs, or both parts in one view. */
export type CommitDetailsLayout = 'tabs' | 'combined';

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

/** workbench.tree.renderIndentGuides, as the details file tree follows it. */
export type TreeIndentGuides = 'none' | 'onHover' | 'always';
