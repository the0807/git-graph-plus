/** The folder a new worktree for `name` gets under `basePath`: the branch name
 *  with its slashes, and the characters a Windows folder name can't hold,
 *  turned into dashes (`feature/login` → `feature-login`), joined with the
 *  base path's own separator, so a Windows path stays one. */
export function worktreeFolder(basePath: string, name: string): string {
  const folder = name.replace(/[\\/:*?"<>|]+/g, '-');
  if (!basePath) return folder;
  const sep = basePath.includes('\\') && !basePath.includes('/') ? '\\' : '/';
  return basePath.replace(/[\\/]+$/, '') + sep + folder;
}

/** A path without its last segment, either separator: '' when there is none.
 *  A folder right under a root keeps the root (`/wt` → `/`, `C:\\wt` → `C:\\`),
 *  which a relative or drive-relative path would otherwise replace. */
export function parentFolder(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (cut < 0) return '';
  const parent = trimmed.slice(0, cut);
  return parent === '' || /^[A-Za-z]:$/.test(parent) ? trimmed.slice(0, cut + 1) : parent;
}
