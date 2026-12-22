import { posix, win32 } from 'path';

const NAME = 'git-graph-plus';

/** The folder for what can be fetched again (avatars): Orca gives a plugin
 *  none, and the user's cache folder is where each OS wants it. */
export function userCacheDir(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): string {
  if (platform === 'win32') return win32.join(env.LOCALAPPDATA || win32.join(home, 'AppData', 'Local'), NAME, 'Cache');
  if (platform === 'darwin') return posix.join(home, 'Library', 'Caches', NAME);
  const xdg = env.XDG_CACHE_HOME;
  return posix.join(xdg && posix.isAbsolute(xdg) ? xdg : posix.join(home, '.cache'), NAME);
}
