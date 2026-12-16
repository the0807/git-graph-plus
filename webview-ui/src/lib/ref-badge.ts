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
