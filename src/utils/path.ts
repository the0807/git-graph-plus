/**
 * Whether paths here compare without regard to case: on Windows and macOS
 * (their usual filesystems ignore it), not on Linux, where `Repo` and `repo`
 * are two directories. The webview has no `process`; it only displays paths,
 * so it ignores case.
 */
function ignoresCase(): boolean {
  return typeof process === 'undefined' || process.platform === 'win32' || process.platform === 'darwin';
}

/**
 * A path in the form two spellings of one path share, tolerating the format
 * differences between VS Code's `Uri.fsPath` (backslashes on Windows, and a
 * possibly different drive-letter case) and git's `rev-parse --show-toplevel`
 * output (forward slashes, lowercase drive). Without this, comparing the two by
 * exact string silently fails on Windows and points the UI at the wrong
 * repository (#30). A drive letter's case never matters; the rest's case
 * only where the platform ignores it.
 */
export function pathKey(p: string): string {
  const slashed = p.replace(/\\/g, '/').replace(/\/+$/, '').replace(/^[A-Za-z]:/, d => d.toLowerCase());
  return ignoresCase() ? slashed.toLowerCase() : slashed;
}

export function samePath(a: string, b: string): boolean {
  if (!a || !b) { return false; }
  return pathKey(a) === pathKey(b);
}

/**
 * The part of `p` below directory `base`, from its separator on (`/x/y` for
 * `p` = `<base>/x/y`, '' for `base` itself), or null when `p` is not inside
 * `base`. Separators and case are tolerated as in `samePath`, and `base` must
 * end at a separator in `p`: `/home/bobby` is not below `/home/bob`.
 */
export function pathBelow(p: string, base: string): string | null {
  const root = base.replace(/[\\/]+$/, '');
  if (!root || p.length < root.length || pathKey(p.slice(0, root.length)) !== pathKey(root)) return null;
  const rest = p.slice(root.length);
  return rest === '' || rest[0] === '/' || rest[0] === '\\' ? rest : null;
}

/** `p` with a leading home directory written as `~`, for display. */
export function tildePath(p: string, home: string): string {
  const rest = home ? pathBelow(p, home) : null;
  return rest === null ? p : '~' + rest;
}

/** The last segment of a path, with either separator and ignoring trailing
 *  ones: what names a repository or a worktree folder. */
export function lastSegment(p: string): string {
  return p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
}
