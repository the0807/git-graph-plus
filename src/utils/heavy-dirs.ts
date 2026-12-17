/**
 * Directory names that hold dependencies, build output or tool state, never
 * a repository or a source change worth refreshing for: the file watcher
 * ignores events under them and repo discovery doesn't descend into them.
 */
export const HEAVY_DIRS: ReadonlySet<string> = new Set([
  '.git', '.hg', '.svn',
  'node_modules', 'vendor', '.venv', 'venv', '__pycache__', '.tox',
  'dist', 'build', 'out', 'target', '.next', '.nuxt', '.gradle',
  '.idea', '.vs', 'coverage', '.nyc_output',
]);
