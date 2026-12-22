import { assertPlainArg } from '../git/arg-safety';
import { currentRepoHost } from '../git/current-host';

/** Resolve a webview-supplied repo-relative path and assert it stays inside
 *  the repository root. Throws when it leaves the root, by traversal
 *  (`../etc/passwd`) or as an absolute path elsewhere; an absolute path
 *  inside the repository is accepted as is.
 *  Returns the absolute resolved path. */
export function resolveRepoRelativePath(repoPath: string, rel: unknown, op: string): string {
  if (typeof rel !== 'string' || rel.length === 0) {
    throw new Error(`Invalid path for ${op}`);
  }
  const { path } = currentRepoHost();
  const fullPath = path.resolve(repoPath, rel);
  const fromRoot = path.relative(repoPath, fullPath);
  // `..` or `../x` leaves the root; a name like `..notes` doesn't.
  if (fromRoot === '..' || fromRoot.startsWith(`..${path.sep}`) || path.isAbsolute(fromRoot)) {
    throw new Error(`Path escapes repository: ${rel}`);
  }
  return fullPath;
}

/** Validate a path that will be passed to git as a positional argument
 *  (worktree destinations, etc.). Rejects values that look like CLI options
 *  to prevent argument injection (`--upload-pack=...`, `-x`). */
export function assertSafeArgPath(p: unknown, op: string): string {
  assertPlainArg(p, 'path', op, reason => new Error(reason));
  return p;
}
