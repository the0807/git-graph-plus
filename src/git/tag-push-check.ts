import { mapLimit } from '../utils/map-limit';
import type { GitHost } from './git-host';
import type { TagPushCheck } from './types';

const REMOTES_AT_ONCE = 4;

/** Look whether `remotes` have `commit`, as far as the last fetch knows, and
 *  which local branches could bring it there. */
export async function checkTagPush(git: Pick<GitHost, 'exec' | 'assertSafeRef'>, commit: string, remotes: readonly string[]): Promise<TagPushCheck> {
  git.assertSafeRef(commit, 'rev-list');
  const lacking = await mapLimit(remotes, REMOTES_AT_ONCE, async remote => {
    git.assertSafeRef(remote, 'rev-list');
    const count = await git.exec(['rev-list', '--count', commit, '--not', `--remotes=${remote}`, '--']);
    return { remote, commits: parseInt(count.trim(), 10) || 0 };
  });
  const missingOn = lacking.filter(r => r.commits > 0);
  if (missingOn.length === 0) return { missingOn, branches: [] };
  const out = await git.exec(['for-each-ref', `--contains=${commit}`, '--format=%(HEAD)%(refname:lstrip=2)', 'refs/heads']);
  // `*` marks the branch checked out, a space the others.
  const lines = out.split('\n').filter(Boolean);
  const branches = [...lines.filter(l => l.startsWith('*')), ...lines.filter(l => !l.startsWith('*'))].map(l => l.slice(1));
  return { missingOn, branches };
}
