import { currentRepoHost } from '../git/current-host';

/** The user's home directory, on the machine the repository is on. */
export function homeDir(): string {
  return currentRepoHost().home;
}

/** Expand a leading `~` (alone or before a path separator) to the home directory. */
export function expandHome(p: string): string {
  return p.replace(/^~(?=$|[\\/])/, () => homeDir());
}
