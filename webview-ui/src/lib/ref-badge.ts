import type { Ref } from './types';

/** Badge accent colors shared by the graph, the details panel and the hover card. */
export const REF_COLORS = {
  tag: '#f0c040',
  worktree: '#4caf50',
  branch: '#63b0f4',
  stash: 'var(--text-secondary, #888)',
} as const;

/** How a ref is written on its badge: `<remote>/<name>` for a remote branch. */
export function refLabel(ref: Ref): string {
  return ref.type === 'remote-branch' ? `${ref.remote}/${ref.name}` : ref.name;
}

/** Whether `ref` is a local branch checked out in a linked worktree. */
export function isWorktreeRef(ref: Ref, worktreeBranches: ReadonlySet<string>): boolean {
  return (ref.type === 'branch' || ref.type === 'head') && worktreeBranches.has(ref.name);
}

/**
 * The badge's accent color. A branch takes `laneColor` (its graph lane) where
 * there is one, and the plain branch color elsewhere.
 */
export function refBadgeColor(ref: Ref, worktree: boolean, laneColor: string = REF_COLORS.branch): string {
  if (ref.type === 'tag') return REF_COLORS.tag;
  if (ref.type === 'stash') return REF_COLORS.stash;
  if (worktree) return REF_COLORS.worktree;
  return laneColor;
}

const DETAIL_ORDER: Partial<Record<Ref['type'], number>> = { head: 0, branch: 1, 'remote-branch': 2, tag: 3 };

/**
 * The refs the details panel and the hover card list: no stash, working-dir
 * or `<remote>/HEAD`, ordered HEAD, branches, remote branches, tags, then by name.
 */
export function detailRefs(refs: readonly Ref[]): Ref[] {
  return refs
    .filter(r => r.type !== 'stash' && r.type !== 'working-dir' && !(r.type === 'remote-branch' && r.name === 'HEAD'))
    .sort((a, b) => ((DETAIL_ORDER[a.type] ?? 4) - (DETAIL_ORDER[b.type] ?? 4)) || refLabel(a).localeCompare(refLabel(b)));
}

const GRAPH_ORDER: Record<Ref['type'], number> = { head: 0, branch: 1, 'remote-branch': 2, tag: 3, stash: 4, 'working-dir': 5 };

/** One badge on a graph row. `cloudUpstream` is set when the local branch's
 *  upstream sits on the same commit and is shown as a cloud mark beside it,
 *  instead of a remote badge of its own. */
export interface GraphRefBadge {
  ref: Ref;
  cloudUpstream: string | null;
}

/**
 * The badges a graph row shows, in order (HEAD, branches, remote branches,
 * tags, stashes), under the source filter (`remoteFilter`: 'local' and/or
 * remote names, empty for all). A remote branch that a local branch on the
 * same commit tracks becomes that local badge's cloud mark, while local
 * badges are shown. `upstreamOf` names a local branch's upstream.
 */
export function graphRefBadges(
  refs: readonly Ref[],
  remoteFilter: readonly string[],
  upstreamOf: (localBranch: string) => string | undefined,
): GraphRefBadge[] {
  const showAll = remoteFilter.length === 0;
  const showLocal = showAll || remoteFilter.includes('local');
  const isLocal = (r: Ref) => r.type === 'branch' || r.type === 'head';
  const remoteRefOn = (upstream: string) => refs.find(r => r.type === 'remote-branch' && refLabel(r) === upstream);
  const trackedHere = new Set<string>();
  for (const r of refs) {
    const upstream = isLocal(r) ? upstreamOf(r.name) : undefined;
    if (upstream) trackedHere.add(upstream);
  }

  return refs
    .filter(r => {
      if (r.type === 'working-dir') return false;
      if (r.type === 'remote-branch') {
        if (r.name === 'HEAD') return false;
        if (!showAll && !remoteFilter.includes(r.remote ?? '')) return false;
        if (showLocal && trackedHere.has(refLabel(r))) return false;
      }
      return !isLocal(r) || showLocal;
    })
    .sort((a, b) => (GRAPH_ORDER[a.type] ?? 4) - (GRAPH_ORDER[b.type] ?? 4))
    .map(ref => {
      const upstream = isLocal(ref) ? upstreamOf(ref.name) : undefined;
      const remoteRef = upstream ? remoteRefOn(upstream) : undefined;
      const cloud = !!remoteRef && (showAll || (showLocal && remoteFilter.includes(remoteRef.remote ?? '')));
      return { ref, cloudUpstream: cloud && upstream ? upstream : null };
    });
}
