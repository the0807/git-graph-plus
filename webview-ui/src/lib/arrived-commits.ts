import { UNCOMMITTED_HASH } from '../../../src/git/uncommitted';
import type { Commit } from './types';

/**
 * The commits of `next` that an action or a fetch added to the graph. Only
 * those above the last commit both logs have: below it are older ones that
 * moved into the loaded window (Load more, or commits above them went away).
 * None when the logs share no commit, as those of two repositories.
 */
export function arrivedCommits(
  known: (hash: string) => boolean,
  next: readonly Pick<Commit, 'hash' | 'unreachable'>[],
): string[] {
  let last = next.length - 1;
  while (last >= 0 && (next[last].hash === UNCOMMITTED_HASH || !known(next[last].hash))) last--;
  const arrived: string[] = [];
  for (let i = 0; i < last; i++) {
    const { hash, unreachable } = next[i];
    // Reflog-only commits come with their toggle, or are what an action left behind.
    if (hash !== UNCOMMITTED_HASH && !unreachable && !known(hash)) arrived.push(hash);
  }
  return arrived;
}
