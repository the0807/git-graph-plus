import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import { delimiter, join } from 'path';

/**
 * PATH for the tests. macOS's /usr/bin/git only looks up the developer tools'
 * git and runs it, which costs ~9ms on every call: put that one's folder first,
 * also for the shells that stand for a server. Unchanged where the git on PATH
 * is another one.
 */
export function pathWithRealGit(path = process.env.PATH ?? '', platform = process.platform): string {
  const first = path.split(delimiter).find(dir => dir && existsSync(join(dir, 'git')));
  if (platform !== 'darwin' || first !== '/usr/bin') return path;
  const dir = execFileSync('/usr/bin/git', ['--exec-path'], { encoding: 'utf-8' }).trim();
  return existsSync(join(dir, 'git')) ? dir + delimiter + path : path;
}
