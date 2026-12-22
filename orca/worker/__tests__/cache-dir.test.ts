import { expect, it } from 'vitest';
import { userCacheDir } from '../cache-dir';

it.each([
  ['darwin', {}, '/Users/a', '/Users/a/Library/Caches/git-graph-plus'],
  ['win32', { LOCALAPPDATA: 'D:\\Local' }, 'C:\\Users\\a', 'D:\\Local\\git-graph-plus\\Cache'],
  ['win32', {}, 'C:\\Users\\a', 'C:\\Users\\a\\AppData\\Local\\git-graph-plus\\Cache'],
  ['linux', { XDG_CACHE_HOME: '/var/cache/a' }, '/home/a', '/var/cache/a/git-graph-plus'],
  // The XDG spec says to ignore a relative path.
  ['linux', { XDG_CACHE_HOME: 'cache' }, '/home/a', '/home/a/.cache/git-graph-plus'],
  ['linux', {}, '/home/a', '/home/a/.cache/git-graph-plus'],
] as const)('is the user\'s cache folder on %s with %o', (platform, env, home, expected) => {
  expect(userCacheDir(platform, env, home)).toBe(expected);
});
