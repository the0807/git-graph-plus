// The hashes of the synthetic uncommitted-changes rows in the graph.
// Imported by the webview too, so this module must stay free of vscode and
// Node imports.

/** The row at the top: the changes in the worktree that is open. */
export const UNCOMMITTED_HASH = 'UNCOMMITTED';

const WORKTREE_PREFIX = `${UNCOMMITTED_HASH}:`;

/** The row of another worktree's changes. Encoded, as the hash also names
 *  elements of the page, where a list of names is split at spaces. */
export function worktreeRowHash(worktreePath: string): string {
  return WORKTREE_PREFIX + encodeURIComponent(worktreePath);
}

/** Whether `hash` is the row of another worktree's changes. */
export function isWorktreeRow(hash: string): boolean {
  return hash.startsWith(WORKTREE_PREFIX);
}

const INDEX_SUFFIX = ':index';

/** Where an image of another worktree is read from: its folder is named by its
 *  row, and what is staged there by this. */
export const worktreeIndexRef = (row: string): string => row + INDEX_SUFFIX;

/** The row a ref of worktreeIndexRef() is about, null for any other. */
export const rowOfIndexRef = (ref: string): string | null =>
  isWorktreeRow(ref) && ref.endsWith(INDEX_SUFFIX) ? ref.slice(0, -INDEX_SUFFIX.length) : null;

/** What the staged files' keys start with: no path in git has two slashes. */
export const STAGED_PREFIX = 'staged//';

/** Tells the entries of a file list apart, where a file with staged and other
 *  changes is there twice. For the files of a commit it is their path. */
export const fileKey = (file: { path: string; staged?: boolean }): string => (file.staged ? STAGED_PREFIX : '') + file.path;

/** Whether `hash` is a row of uncommitted changes, of any worktree, and so no commit. */
export function isUncommittedRow(hash: string): boolean {
  return hash === UNCOMMITTED_HASH || isWorktreeRow(hash);
}
