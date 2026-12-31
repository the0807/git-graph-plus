import type { BranchInfo, LocalBranch, RemoteBranch } from './types';
import { splitUpstreamRef } from './upstream-ref';

// Imported by the webview too, so this module must stay free of vscode and
// Node imports.

/** Not `!branch.remote`: a ref right under `refs/remotes/`, as git-svn makes
 *  them (`refs/remotes/trunk`), has '' for its remote. */
export function isLocalBranch(branch: BranchInfo): branch is LocalBranch {
  return branch.remote === undefined;
}

export function isRemoteBranch(branch: BranchInfo): branch is RemoteBranch {
  return branch.remote !== undefined;
}

export function findLocalBranch(branches: readonly BranchInfo[], name: string): LocalBranch | undefined {
  return branches.find((b): b is LocalBranch => isLocalBranch(b) && b.name === name);
}

/** The branch checked out here; none on a detached HEAD. */
export function findCurrentBranch(branches: readonly BranchInfo[]): LocalBranch | undefined {
  return branches.find((b): b is LocalBranch => isLocalBranch(b) && b.current);
}

/** `origin/feat/x` -> remote `origin`, branch `feat/x`. By the remote the
 *  branch list found, as a remote's name may contain '/' too. */
export function remoteBranchParts(branch: RemoteBranch): { remote: string; branch: string } {
  return splitUpstreamRef(branch.name, branch.remote ? [branch.remote] : []);
}
