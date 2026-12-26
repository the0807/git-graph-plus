import { HEADS_PREFIX, REMOTES_PREFIX } from './ref-names';
import type { BranchInfo } from './types';

// Imported by the webview too, so this module must stay free of vscode and
// Node imports.

/**
 * Each local branch and the remote branch it is the local copy of, as full
 * refs, both ways. Several branches can track one upstream (`git switch -c
 * feat origin/main` sets it): it belongs to the one of the same name, or to
 * the only one tracking it.
 */
export function branchPairs(branches: readonly BranchInfo[]): Map<string, string> {
  const remotes = new Map(branches.filter(b => b.remote).map(b => [b.name, b]));
  const trackers = new Map<string, string[]>();
  for (const { name, remote, upstream } of branches) {
    if (remote || !upstream || !remotes.has(upstream)) continue;
    const others = trackers.get(upstream);
    if (others) others.push(name);
    else trackers.set(upstream, [name]);
  }
  const pairs = new Map<string, string>();
  for (const [upstream, locals] of trackers) {
    const sameName = upstream.slice(remotes.get(upstream)!.remote!.length + 1);
    const local = locals.length === 1 ? locals[0] : locals.find(name => name === sameName);
    if (local === undefined) continue;
    pairs.set(HEADS_PREFIX + local, REMOTES_PREFIX + upstream);
    pairs.set(REMOTES_PREFIX + upstream, HEADS_PREFIX + local);
  }
  return pairs;
}
