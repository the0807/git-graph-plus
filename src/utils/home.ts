import { homedir } from 'os';

/** The user's home directory. */
export function homeDir(): string {
  return homedir();
}

/** Expand a leading `~` (alone or before a path separator) to the home directory. */
export function expandHome(p: string): string {
  return p.replace(/^~(?=$|[\\/])/, () => homeDir());
}
