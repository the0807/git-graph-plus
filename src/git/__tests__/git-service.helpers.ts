import { GitRefs } from '../git-refs';
import type { GitService } from '../git-service';
import type { LocalBranch } from '../types';

type Exec = (args: string[], opts?: never) => Promise<string>;
type SharedRemoteNames = { remoteNames: { cache: Map<string, unknown>; reads: Map<string, unknown> } };

const seededRemotes = new WeakMap<GitService, string[]>();

/** Forget the `git remote` list GitRefs shares per repo path, so one
 *  test's fake git doesn't answer for the next one on the same path. */
function forgetRemoteNames(service: GitService): void {
  const shared = (GitRefs as unknown as SharedRemoteNames).remoteNames;
  const key = `${service.repoHost.id}\0${service.rootPath}`;
  shared.cache.delete(key);
  shared.reads.delete(key);
}

/** Replaces GitService's private exec so a test can answer each git call.
 *  `git remote` is answered from {@link seedRemoteNames} when seeded. */
export function mockExec(service: GitService, fn: Exec): void {
  forgetRemoteNames(service);
  // Reads are shared per repo path across instances: a read a previous test
  // left running on the same path must not answer this test's fake git.
  service.invalidateReads();
  (service as unknown as { exec: Exec }).exec = (args, opts) => {
    const names = seededRemotes.get(service);
    if (names && args.length === 1 && args[0] === 'remote') return Promise.resolve(names.join('\n'));
    return fn(args, opts);
  };
}

/** The remotes the fake git reports (`git remote`), before or after mockExec. */
export function seedRemoteNames(service: GitService, names: string[]): void {
  seededRemotes.set(service, names);
  forgetRemoteNames(service);
}

export function branch(name: string, over: Partial<LocalBranch> = {}): LocalBranch {
  return { name, current: false, ahead: 0, behind: 0, hash: 'abc1234', ...over };
}
