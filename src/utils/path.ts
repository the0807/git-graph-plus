/**
 * Compare two filesystem paths for equality, tolerating the format differences
 * that arise between VS Code's `Uri.fsPath` (backslashes on Windows, and a
 * possibly different drive-letter case) and git's `rev-parse --show-toplevel`
 * output (forward slashes, lowercase drive). Without this, comparing the two by
 * exact string — or by `path.resolve`, which normalizes separators but not case
 * — silently fails on Windows and points the UI at the wrong repository.
 *
 * Mirrors the case-insensitive normalization already used for repo de-duplication
 * in RepoDiscoveryService. See issue #30.
 */
function canonical(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function samePath(a: string, b: string): boolean {
  if (!a || !b) { return false; }
  return canonical(a) === canonical(b);
}

/**
 * The part of `p` below directory `base`, from its separator on (`/x/y` for
 * `p` = `<base>/x/y`, '' for `base` itself), or null when `p` is not inside
 * `base`. Separators and case are tolerated as in `samePath`, and `base` must
 * end at a separator in `p`: `/home/bobby` is not below `/home/bob`.
 */
export function pathBelow(p: string, base: string): string | null {
  const root = base.replace(/[\\/]+$/, '');
  if (!root || p.length < root.length || canonical(p.slice(0, root.length)) !== canonical(root)) return null;
  const rest = p.slice(root.length);
  return rest === '' || rest[0] === '/' || rest[0] === '\\' ? rest : null;
}

/** `p` with a leading home directory written as `~`, for display. */
export function tildePath(p: string, home: string): string {
  const rest = home ? pathBelow(p, home) : null;
  return rest === null ? p : '~' + rest;
}
