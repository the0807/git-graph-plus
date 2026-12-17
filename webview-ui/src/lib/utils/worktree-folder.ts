/** The folder a new worktree for `name` gets under `basePath`: the branch name
 *  with its slashes turned into dashes (`feature/login` → `feature-login`),
 *  joined with the base path's own separator, so a Windows path stays one. */
export function worktreeFolder(basePath: string, name: string): string {
  const folder = name.replace(/[\\/]+/g, '-');
  if (!basePath) return folder;
  const sep = basePath.includes('\\') && !basePath.includes('/') ? '\\' : '/';
  return basePath.replace(/[\\/]+$/, '') + sep + folder;
}

/** The last segment of a path, either separator: what names a worktree. */
export function folderName(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
}

/** A path without its last segment, either separator: '' when there is none. */
export function parentFolder(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return cut > 0 ? trimmed.slice(0, cut) : '';
}
