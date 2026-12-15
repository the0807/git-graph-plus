import { GitError } from './git-error';
import { hasControlChars } from './control-chars';
import type { UserConfigScope, UserDetails, UserIdentity } from './types';

/** The git access GitUserConfig needs, provided by GitService. */
export interface UserConfigGitHost {
  exec(args: string[], options?: { silent?: boolean }): Promise<string>;
}

/** Rejects config values git would misread (a leading `-` is parsed as an
 *  option even through spawn argv) or that make no sense as an identity. */
function assertSafeConfigValue(value: string, key: string): void {
  if (value.length === 0) {
    throw new GitError(`${key} must not be empty`, null, []);
  }
  if (value.startsWith('-')) {
    throw new GitError(`${key} must not start with '-'`, null, []);
  }
  if (hasControlChars(value)) {
    throw new GitError(`${key} contains control characters`, null, []);
  }
}

/** The commit identity: `user.name` and `user.email` in the local and global config. */
export class GitUserConfig {
  constructor(private readonly git: UserConfigGitHost) {}

  /** Reads `user.name` / `user.email` from the local and global scopes, plus
   *  the effective value git resolves for this repo. Unset keys are `null`. */
  async details(): Promise<UserDetails> {
    const get = async (key: 'user.name' | 'user.email', scope?: UserConfigScope): Promise<string | null> => {
      try {
        const args = scope ? ['config', `--${scope}`, '--get', key] : ['config', '--get', key];
        const v = (await this.git.exec(args, { silent: true })).trim();
        return v || null;
      } catch {
        return null; // exit 1: key not set
      }
    };
    const read = async (scope?: UserConfigScope): Promise<UserIdentity> => {
      const [name, email] = await Promise.all([get('user.name', scope), get('user.email', scope)]);
      return { name, email };
    };
    const [local, global, effective] = await Promise.all([read('local'), read('global'), read()]);
    return { local, global, effective };
  }

  /** Writes `user.name` and `user.email` to the given scope. Both values are
   *  validated before anything is written, so a bad email can't leave the
   *  scope with only the name changed. */
  async setIdentity(scope: UserConfigScope, name: string, email: string): Promise<void> {
    const n = name.trim();
    const e = email.trim();
    assertSafeConfigValue(n, 'user.name');
    assertSafeConfigValue(e, 'user.email');
    await this.git.exec(['config', `--${scope}`, 'user.name', n]);
    await this.git.exec(['config', `--${scope}`, 'user.email', e]);
  }

  /** Removes `user.name` and `user.email` from the given scope. A key that is
   *  already unset is not an error (`git config --unset-all` exits 5). */
  async unsetIdentity(scope: UserConfigScope): Promise<void> {
    for (const key of ['user.name', 'user.email']) {
      try {
        await this.git.exec(['config', `--${scope}`, '--unset-all', key], { silent: true });
      } catch (err) {
        if (!(err instanceof GitError && err.exitCode === 5)) throw err;
      }
    }
  }
}
