import { REMOTES_PREFIX, shortRefName, tagNameOf } from '../../../src/git/ref-names';
import { remoteBranchLabel, remoteBranchTip } from './remote-address';
import { isCommitHash, shortenRef } from './utils/git-ref';

/** What the pill of a ref in a modal shows: a codicon for what it is, its name,
 *  and the tooltip of a remote branch (null for one that only says a cut name). */
export interface RefPill { icon: string; label: string; tip: string | null }

/** The pill of `ref`: a hash, a full ref, or the name of a local branch. */
export function refPill(ref: string): RefPill {
  if (ref.startsWith(REMOTES_PREFIX)) {
    const branch = shortRefName(ref);
    return { icon: 'cloud', label: remoteBranchLabel(branch), tip: remoteBranchTip(branch) };
  }
  const icon = tagNameOf(ref) !== null ? 'tag' : isCommitHash(ref) ? 'git-commit' : 'git-branch';
  return { icon, label: shortenRef(ref), tip: null };
}
