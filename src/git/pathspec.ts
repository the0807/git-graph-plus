/**
 * Paths as literal pathspecs. Without the `:(literal)` magic git reads a path
 * as a glob, so a file named `[ab].txt` or `a*.txt` also matches `a.txt`, and
 * a diff, patch, stage or restore of it takes that file in too.
 *
 * Per path rather than through `--literal-pathspecs`: some commands
 * (`stash push --keep-index`) pass git's own `:/` magic internally, which the
 * global option breaks.
 */
export function literalPaths(paths: readonly string[]): string[] {
  return paths.map(p => `:(literal)${p}`);
}
