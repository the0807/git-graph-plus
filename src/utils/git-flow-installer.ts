import { join } from 'path';
import { currentRepoHost } from '../git/current-host';
import { exists, findPackageManager } from './package-manager';

/** How to get git-flow-next where there is no package manager we know. */
export const GIT_FLOW_DOWNLOAD_URL = 'https://github.com/gittower/git-flow-next/releases/latest';

/** The Homebrew formulas that own the same `git-flow` command. */
const OLD_FORMULAS = ['git-flow', 'git-flow-avh'];

/** What the package managers call it. */
const PACKAGES = { brew: 'git-flow-next', winget: '--id GitTower.GitFlowNext --exact', scoop: 'git-flow-next' };

export interface InstallPlan {
  command: string;
  /** The old Homebrew formula the command unlinks first, if it is installed. */
  replaces?: string;
}

/** The shell command that installs git-flow-next with the package manager
 *  found here, or null when there is none, or the repository, and so its git,
 *  is on a server. */
export function gitFlowInstallPlan(
  platform?: NodeJS.Platform,
  pathVar?: string,
  has: (path: string) => boolean = exists,
): InstallPlan | null {
  if (currentRepoHost().id !== 'local') return null;
  const manager = findPackageManager({ platform, pathVar, has });
  if (!manager) return null;
  const install = `${manager.command} install ${PACKAGES[manager.name]}`;
  if (manager.name !== 'brew') return { command: install };
  // Homebrew refuses to install it next to a linked old one. Unlinking keeps
  // the old one, so it can be linked again.
  const replaces = OLD_FORMULAS.find(name => has(join(manager.prefix, 'opt', name)));
  return replaces ? { command: `${manager.command} unlink ${replaces} && ${install}`, replaces } : { command: install };
}
