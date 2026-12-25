import { lstatSync } from 'fs';
import { delimiter, dirname, join } from 'path';

/** Where Homebrew installs itself: a VS Code not started from a shell may lack
 *  its folder on PATH. */
export const BREW_DIRS: readonly string[] = ['/opt/homebrew/bin', '/usr/local/bin', '/home/linuxbrew/.linuxbrew/bin'];

/** The machine to look on; this one by default. */
export interface PackageMachine {
  platform?: NodeJS.Platform;
  pathVar?: string;
  has?: (path: string) => boolean;
}

/** lstat, not access: a winget alias on Windows can't be opened, only listed. */
export function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

export type PackageManager =
  /** `command` is its full path when PATH lacks it; `prefix` holds bin/ and opt/. */
  | { name: 'brew'; command: string; prefix: string }
  | { name: 'winget' | 'scoop'; command: string };

/** The package manager found here, or null when there is none we know. */
export function findPackageManager({ platform = process.platform, pathVar = process.env.PATH ?? '', has = exists }: PackageMachine = {}): PackageManager | null {
  const dirs = pathVar.split(delimiter).filter(Boolean);
  if (platform === 'win32') {
    const onPath = (...names: string[]) => dirs.some(dir => names.some(name => has(join(dir, name))));
    if (onPath('winget.exe')) return { name: 'winget', command: 'winget' };
    if (onPath('scoop.cmd', 'scoop.ps1')) return { name: 'scoop', command: 'scoop' };
    return null;
  }
  const onPath = dirs.find(dir => has(join(dir, 'brew')));
  const dir = onPath ?? BREW_DIRS.find(d => has(join(d, 'brew')));
  if (!dir) return null;
  return { name: 'brew', command: onPath ? 'brew' : join(dir, 'brew'), prefix: dirname(dir) };
}

/** The shell command that installs a program, given what each package manager
 *  calls it; null without a package manager we know. */
export function installCommand(packages: Readonly<Record<PackageManager['name'], string>>, machine?: PackageMachine): string | null {
  const manager = findPackageManager(machine);
  return manager && `${manager.command} install ${packages[manager.name]}`;
}
