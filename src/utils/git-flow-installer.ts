import { lstatSync } from 'fs';
import { delimiter, dirname, join } from 'path';
import { currentRepoHost } from '../git/current-host';

/** How to get git-flow-next where there is no package manager we know. */
export const GIT_FLOW_DOWNLOAD_URL = 'https://github.com/gittower/git-flow-next/releases/latest';

/** Where Homebrew installs itself: a VS Code not started from a shell may lack
 *  its folder on PATH. */
const BREW_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/home/linuxbrew/.linuxbrew/bin'];

/** The Homebrew formulas that own the same `git-flow` command. */
const OLD_FORMULAS = ['git-flow', 'git-flow-avh'];

export interface InstallPlan {
  command: string;
  /** The old Homebrew formula the command unlinks first, if it is installed. */
  replaces?: string;
}

/** lstat, not access: a winget alias on Windows can't be opened, only listed. */
function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/** The shell command that installs git-flow-next with the package manager
 *  found here, or null when there is none, or the repository, and so its git,
 *  is on a server. */
export function gitFlowInstallPlan(
  platform: NodeJS.Platform = process.platform,
  pathVar: string = process.env.PATH ?? '',
  has: (path: string) => boolean = exists,
): InstallPlan | null {
  if (currentRepoHost().id !== 'local') return null;
  const dirs = pathVar.split(delimiter).filter(Boolean);
  if (platform === 'win32') {
    const onPath = (...names: string[]) => dirs.some(dir => names.some(name => has(join(dir, name))));
    if (onPath('winget.exe')) return { command: 'winget install --id GitTower.GitFlowNext --exact' };
    if (onPath('scoop.cmd', 'scoop.ps1')) return { command: 'scoop install git-flow-next' };
    return null;
  }

  const onPath = dirs.find(dir => has(join(dir, 'brew')));
  const dir = onPath ?? BREW_DIRS.find(d => has(join(d, 'brew')));
  if (!dir) return null;
  const brew = onPath ? 'brew' : join(dir, 'brew');
  const install = `${brew} install git-flow-next`;
  // Homebrew refuses to install it next to a linked old one. Unlinking keeps
  // the old one, so it can be linked again.
  const replaces = OLD_FORMULAS.find(name => has(join(dirname(dir), 'opt', name)));
  return replaces ? { command: `${brew} unlink ${replaces} && ${install}`, replaces } : { command: install };
}
