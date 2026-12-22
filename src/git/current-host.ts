import { setPathRules } from '../utils/path';
import { localRepoHost } from './local-repo-host';
import type { RepoHost } from './repo-host';

let source: () => RepoHost = () => localRepoHost;

/** Where the repositories are that the running code is about: this machine in
 *  VS Code, and in Orca what the running tab's workspace is on. */
export const currentRepoHost = (): RepoHost => source();

/** Called once, when Orca's worker starts. */
export function setRepoHostSource(next: () => RepoHost): void {
  source = next;
  setPathRules(next);
}
