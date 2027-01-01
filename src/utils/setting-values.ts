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

/** Which of a commit's dates is shown: when it was written, or when it was
 *  last rewritten, as by an amend or a rebase (issue #147). */
export type DateSource = 'author' | 'committer';

export interface DateFormatSettings {
  type: DateType;
  source: DateSource;
  /** For absolute dates; empty = the locale's own format. */
  pattern: string;
  locale: string;
}

/** workbench.tree.renderIndentGuides, as the details file tree follows it. */
export type TreeIndentGuides = 'none' | 'onHover' | 'always';
