import type { GitService } from '../git/git-service';
import type { BisectState, BranchData, ShownRefs } from '../git/types';
import { logWarning } from '../utils/log';
import { withForgeTerms } from '../utils/remote-forge';

/** The refs, fetched in parallel. */
export async function fetchBranchData(git: GitService): Promise<BranchData> {
  const [head, branches, tags, remotes, preferredRemote, stashes, worktrees] = await Promise.all([
    git.head(),
    git.branches(),
    git.tags(),
    git.remotes(),
    git.preferredRemote(),
    git.stashList(),
    git.worktreeList(),
  ]);
  return { head, branches, tags, remotes: withForgeTerms(remotes), preferredRemote, stashes, worktrees };
}

/** The refs as the webview gets them. */
export const shownRefs = (data: BranchData): ShownRefs => ({ ...data, tags: data.tags.map(tag => tag.name) });

/** Where the bisect stands, null outside one. On failure the banner just
 *  isn't shown, so the error is only logged. */
export function readBisectState(git: GitService): Promise<BisectState | null> {
  return git.bisectStatus().catch((err: unknown) => {
    logWarning('reading the bisect state failed', err);
    return null;
  });
}
