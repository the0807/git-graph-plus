import { compareBranches } from '../../../src/git/branch-order';
import { LOCAL_SOURCE } from '../../../src/git/source-filter';
import type { Ref, WorktreeInfo } from './types';

/** Badge accent colors shared by the graph, the details panel and the hover
 *  card. The role colors follow the graph color scheme (see App.svelte). */
export const REF_COLORS = {
  tag: 'var(--role-tag)',
  worktree: 'var(--role-worktree)',
  branch: 'var(--role-branch)',
  stash: 'var(--text-secondary, #888)',
} as const;

/** A remote branch's full short name, `<remote>/<name>`, as git writes it. */
export function remoteBranchName(rb: { remote: string; name: string }): string {
  return `${rb.remote}/${rb.name}`;
}

/** A ref's name in full: `<remote>/<name>` for a remote branch. */
export function refLabel(ref: Ref): string {
  return ref.type === 'remote-branch' ? remoteBranchName(ref) : ref.name;
}

/** Names a badge in a list. A branch keeps it when it is checked out or left,
 *  so that its badge can show the change (fillAsHead). */
export function refKey(ref: Ref): string {
  return `${ref.type === 'head' ? 'branch' : ref.type}:${refLabel(ref)}`;
}

/** Whether `ref` is a remote's symbolic HEAD (`origin/HEAD`): an alias of
 *  another remote branch, so no list or menu shows it as a ref of its own. */
export function isRemoteHead(ref: Ref): boolean {
  return ref.type === 'remote-branch' && ref.name === 'HEAD';
}

const REF_TYPE_ORDER: Record<Ref['type'], number> = { head: 0, branch: 1, 'remote-branch': 2, tag: 3, stash: 4 };

/** What the order of refs depends on (`branchStore` has it). */
export interface RefOrder {
  /** The default branches, by refKey. */
  readonly defaultBranches: ReadonlySet<string>;
  /** The branches other worktrees have checked out. */
  readonly worktreeBranches: ReadonlyMap<string, WorktreeInfo>;
}

const WORKTREE_ORDER: Record<WorktreeIcon, number> = { home: 1, worktree: 2 };

/** The order refs are listed in on a commit: HEAD, local branches, remote
 *  branches (by remote), tags, stashes. Branches are in the sidebar's order,
 *  the default one first and the rest by name, but those of other worktrees,
 *  which can't be checked out here, come last, the main one's before the rest. */
export function compareRefs({ defaultBranches, worktreeBranches }: RefOrder): (a: Ref, b: Ref) => number {
  const branch = (ref: Ref) => ({ name: ref.name, isDefault: defaultBranches.has(refKey(ref)) });
  const worktree = (ref: Ref) => {
    const icon = worktreeIconOf(ref, worktreeBranches);
    return icon ? WORKTREE_ORDER[icon] : 0;
  };
  return (a, b) => {
    const byType = REF_TYPE_ORDER[a.type] - REF_TYPE_ORDER[b.type];
    if (byType) return byType;
    if (a.type === 'remote-branch' && b.type === 'remote-branch') {
      return a.remote.localeCompare(b.remote) || compareBranches(branch(a), branch(b));
    }
    return a.type === 'branch' ? worktree(a) - worktree(b) || compareBranches(branch(a), branch(b)) : a.name.localeCompare(b.name);
  };
}

export type WorktreeIcon = 'home' | 'worktree';

/** The codicon of a worktree: a house for the main one, as in the sidebar. */
export function worktreeIcon({ isMain }: Pick<WorktreeInfo, 'isMain'>): WorktreeIcon {
  return isMain ? 'home' : 'worktree';
}

/** The icon of the other worktree that has the local branch `ref` checked out, if one has. */
export function worktreeIconOf(ref: Ref, worktreeBranches: ReadonlyMap<string, WorktreeInfo>): WorktreeIcon | null {
  const worktree = ref.type === 'branch' ? worktreeBranches.get(ref.name) : undefined;
  return worktree ? worktreeIcon(worktree) : null;
}

/**
 * The badge's accent color. A branch takes `laneColor` (its graph lane) where
 * there is one, and the plain branch color elsewhere.
 */
export function refBadgeColor(ref: Ref, worktree: WorktreeIcon | null, laneColor: string = REF_COLORS.branch): string {
  if (ref.type === 'tag') return REF_COLORS.tag;
  if (ref.type === 'stash') return REF_COLORS.stash;
  if (worktree) return REF_COLORS.worktree;
  return laneColor;
}

/** The codicons on a badge's colored block: what the ref is, and for the
 *  current branch a check mark. A spinner in its place, and as wide,
 *  while it is being checked out. */
export function refBadgeIcons(ref: Ref, worktree: WorktreeIcon | null, checkingOut = false): string[] {
  if (checkingOut) return ['loading'];
  switch (ref.type) {
    case 'head': return ['check'];
    case 'branch': return [worktree ?? 'git-branch'];
    case 'remote-branch': return ['cloud'];
    case 'tag': return ['tag'];
    case 'stash': return ['archive'];
  }
}

/** The cloud mark on a badge: the local branch's upstream is on the same commit,
 *  and has no remote badge of its own, or the tag is on these remotes too. */
export type CloudMark = { upstream: string } | { tagOn: readonly string[] };

/** One badge on a graph row. */
export interface GraphRefBadge {
  ref: Ref;
  cloud: CloudMark | null;
}

/** What the badges of a commit depend on (`branchStore` has it). */
export interface BadgeSource extends RefOrder {
  /** The remotes each tag is on, by the tag's name. */
  readonly tagRemotes: ReadonlyMap<string, readonly string[]>;
}

/**
 * The badges a graph row shows, in order (`compareRefs`), under the source
 * filter (`remoteFilter`: LOCAL_SOURCE and/or remote names, empty for all). A remote branch that a local branch on the
 * same commit tracks becomes that local badge's cloud mark, while local
 * badges are shown. A tag has one for the shown remotes it is on. `upstreamOf` names a local branch's upstream.
 */
export function graphRefBadges(
  refs: readonly Ref[],
  remoteFilter: readonly string[],
  upstreamOf: (localBranch: string) => string | undefined,
  source: BadgeSource,
): GraphRefBadge[] {
  const showAll = remoteFilter.length === 0;
  const showLocal = showAll || remoteFilter.includes(LOCAL_SOURCE);
  const isLocal = (r: Ref) => r.type === 'branch' || r.type === 'head';
  const remoteRefOn = (upstream: string) => refs.find((r): r is Extract<Ref, { type: 'remote-branch' }> => r.type === 'remote-branch' && refLabel(r) === upstream);
  const trackedHere = new Set<string>();
  for (const r of refs) {
    const upstream = isLocal(r) ? upstreamOf(r.name) : undefined;
    if (upstream) trackedHere.add(upstream);
  }

  return refs
    .filter(r => {
      if (r.type === 'remote-branch') {
        if (isRemoteHead(r)) return false;
        if (!showAll && !remoteFilter.includes(r.remote)) return false;
        if (showLocal && trackedHere.has(refLabel(r))) return false;
      }
      return !isLocal(r) || showLocal;
    })
    .sort(compareRefs(source))
    .map(ref => {
      if (ref.type === 'tag') {
        const tagOn = (source.tagRemotes.get(ref.name) ?? []).filter(remote => showAll || remoteFilter.includes(remote));
        return { ref, cloud: tagOn.length > 0 ? { tagOn } : null };
      }
      const upstream = isLocal(ref) ? upstreamOf(ref.name) : undefined;
      const remoteRef = upstream ? remoteRefOn(upstream) : undefined;
      const cloud = !!remoteRef && (showAll || (showLocal && remoteFilter.includes(remoteRef.remote)));
      return { ref, cloud: cloud && upstream ? { upstream } : null };
    });
}

/** The badges of a commit's own details, in the panel and on its hover card:
 *  as on the graph's row, whatever its filter, but for the stash. */
export function detailRefBadges(
  refs: readonly Ref[],
  upstreamOf: (localBranch: string) => string | undefined,
  source: BadgeSource,
): GraphRefBadge[] {
  return graphRefBadges(refs.filter(r => r.type !== 'stash'), [], upstreamOf, source);
}
