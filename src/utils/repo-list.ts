import type { RepoInfo } from '../git/types';
import { lastSegment, samePath } from './path';

/** The entry the repo picker shows for `repoPath`: the discovered one, or one
 *  made from its folder name when discovery didn't surface it (VS Code's SCM
 *  focused a repo deeper than the scan goes, issue #96). Shared with the
 *  webview. */
export function repoEntry(repos: readonly RepoInfo[], repoPath: string): RepoInfo {
  return repos.find(r => samePath(r.path, repoPath)) ?? { path: repoPath, name: lastSegment(repoPath), type: 'root' };
}

/** `repos` with `repoPath` in it, added at the end when it is missing. */
export function withRepo(repos: readonly RepoInfo[], repoPath: string): RepoInfo[] {
  return repos.some(r => samePath(r.path, repoPath)) ? [...repos] : [...repos, repoEntry(repos, repoPath)];
}
