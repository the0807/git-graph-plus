import { GitError } from './git-error';
import type { UserConfigScope } from './types';

/**
 * One `git config --get` value, or null when the key isn't set: git says so
 * with exit 1. Any other failure (an unreadable or broken config file) is
 * thrown, so it isn't mistaken for an unset key.
 */
export async function readConfigValue(
  git: { exec(args: string[]): Promise<string> },
  key: string,
  scope?: UserConfigScope,
): Promise<string | null> {
  const args = scope ? ['config', `--${scope}`, '--get', key] : ['config', '--get', key];
  try {
    return (await git.exec(args)).trim() || null;
  } catch (err) {
    if (err instanceof GitError && err.exitCode === 1) return null;
    throw err;
  }
}
