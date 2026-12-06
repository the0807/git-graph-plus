// Graph layout algorithm ported from SourceGit (https://github.com/sourcegit-scm/sourcegit)
// Copyright (c) SourceGit contributors, licensed under MIT License.

import type { BranchInfo, Commit, GraphNode, ParentConnection } from './types';
import type { FoldState } from './commit-filter';

const COLOR_PALETTE = [
  '#63b0f4', '#73d13d', '#ff7a45', '#b37feb',
  '#f759ab', '#36cfc9', '#ffc53d', '#ff4d4f',
  '#597ef7', '#9254de', '#43e8d8', '#faad14',
];

// ── SourceGit-faithful data structures ──

export interface GraphPath {
  points: Array<{ x: number; y: number }>;
  color: number;
  colorOverride?: string;
  /** Reflog-only segment (#64): drawn as a gray line. */
  unreachable?: boolean;
}

export interface GraphLink {
  start: { x: number; y: number };
  control: { x: number; y: number };
  end: { x: number; y: number };
  color: number;
  colorOverride?: string;
  /** Leaves a reflog-only commit (#64). */
  unreachable?: boolean;
}

export interface GraphDot {
  center: { x: number; y: number };
  color: number;
  colorOverride?: string;
  type: 'default' | 'head' | 'merge';
  localOnly: boolean;
  remoteTip: boolean;
  /** Set on merges that can be folded. */
  fold?: FoldState;
  /** Reflog-only commit (#64): drawn as a dashed hollow gray node. */
  unreachable?: boolean;
}

export interface BuildGraphOptions {
  foldState?: ReadonlyMap<string, FoldState>;
}

export interface FullGraphData {
  paths: GraphPath[];
  links: GraphLink[];
  dots: GraphDot[];
  /** Per-commit left margin (X of content start) */
  commitLeftMargin: number[];
}


// ── PathHelper (exact SourceGit port) ──
class PathHelper {
  path: GraphPath;
  next: string;
  lastX: number;
  private lastY: number;
  private endY: number = 0;
  /** Last point of the most recent left slide made by pass(). */
  private slideEnd: { x: number; y: number } | null = null;

  get isMerged(): boolean { return false; } // simplified

  constructor(next: string, color: number, start: { x: number; y: number }, to?: { x: number; y: number }) {
    this.next = next;
    this.path = { points: [], color };

    if (to) {
      this.lastX = to.x;
      this.lastY = to.y;
      this.path.points.push(start);
      this.path.points.push(to);
      this.endY = to.y;
    } else {
      this.lastX = start.x;
      this.lastY = start.y;
      this.path.points.push(start);
      this.endY = start.y;
    }
  }

  /**
   * Moving left to x right after the rail turned right into this row (a new
   * merge lane opened while the lanes beside it slide): retarget that right
   * turn to x instead of overshooting and hooking back (#84 follow-up).
   * Returns false when the tail is not such a turn.
   */
  private retargetRightTurn(x: number, y: number, halfH: number, endY: number): boolean {
    const points = this.path.points;
    if (points.length < 2) return false;
    const tail = points[points.length - 1];
    const prev = points[points.length - 2];
    if (tail.y !== y - halfH || prev.x >= tail.x || x <= prev.x) return false;
    points.pop();
    this.endY = prev.y;
    this.add(x, endY);
    return true;
  }

  /** Path passes through this row without a commit */
  pass(x: number, y: number, halfH: number) {
    if (x > this.lastX) {
      this.add(this.lastX, this.lastY);
      this.add(x, y - halfH);
    } else if (x < this.lastX && this.retargetRightTurn(x, y, halfH, y + halfH)) {
      y += halfH;
    } else if (x < this.lastX) {
      const points = this.path.points;
      const tail = points[points.length - 1];
      if (tail === this.slideEnd && points.length > 1 && tail.y === y - halfH) {
        // Still sliding left from the row above: stretch that slide instead of
        // starting a new one, so a multi-row slide is one smooth curve rather
        // than a wiggle per row (#84).
        points.pop();
        this.endY = points[points.length - 1].y;
      } else {
        this.add(this.lastX, y - halfH);
      }
      y += halfH;
      this.add(x, y);
      this.slideEnd = points[points.length - 1];
    }
    this.lastX = x;
    this.lastY = y;
  }

  /** Path has a commit at this row, continues to next parent */
  goto(x: number, y: number, halfH: number) {
    if (x > this.lastX) {
      this.add(this.lastX, this.lastY);
      this.add(x, y - halfH);
    } else if (x < this.lastX && this.retargetRightTurn(x, y, halfH, y)) {
      // Turned straight into the commit.
    } else if (x < this.lastX) {
      let minY = y - halfH;
      if (minY > this.lastY) minY -= halfH;
      this.add(this.lastX, minY);
      this.add(x, y);
    }
    this.lastX = x;
    this.lastY = y;
  }

  /**
   * Continue the rail as a fresh path from its current point. Used where a
   * reflog-only rail (#64) reaches its first reachable commit: the part above
   * is drawn gray, the rest like any other rail.
   */
  restart(): GraphPath {
    // A straight run leaves no point behind, so close the old path here first.
    this.add(this.lastX, this.lastY);
    const { color, colorOverride } = this.path;
    this.path = { points: [{ x: this.lastX, y: this.lastY }], color };
    if (colorOverride !== undefined) this.path.colorOverride = colorOverride;
    this.endY = this.lastY;
    this.slideEnd = null;
    return this.path;
  }

  /** Path ends at this row */
  end(x: number, y: number, halfH: number) {
    if (x > this.lastX) {
      this.add(this.lastX, this.lastY);
      this.add(x, y - halfH);
    } else if (x < this.lastX) {
      this.add(this.lastX, y - halfH);
    }
    this.add(x, y);
    this.lastX = x;
    this.lastY = y;
  }

  private add(x: number, y: number) {
    if (this.endY < y) {
      this.path.points.push({ x, y });
      this.endY = y;
    }
  }
}

// ── Remote-only detection ──
// Finds commits that exist only on remote branches (between remote tip and local branch).
// Uses upstream tracking info for accurate local↔remote branch matching.

function buildUpstreamMap(branches: BranchInfo[]): Map<string, string> {
  // Maps "remote/branch" (upstream) → local branch hash
  const map = new Map<string, string>();
  for (const b of branches) {
    if (!b.remote && b.upstream) {
      map.set(b.upstream, b.hash);
    }
  }
  return map;
}

function buildRemoteOnlyData(commits: Commit[], branches: BranchInfo[], hashIndex: Map<string, number>): { tipSet: Set<string>; allSet: Set<string> } {
  // upstream map: "origin/main" → local branch hash
  const upstreamMap = buildUpstreamMap(branches);

  // Fallback: name-based map from commit refs (for branches without explicit upstream)
  const localBranchMap = new Map<string, string>();
  for (const c of commits) {
    for (const r of c.refs) {
      if (r.type === 'branch' || r.type === 'head') {
        localBranchMap.set(r.name, c.hash);
      }
    }
  }

  // Find remote tips with their corresponding local hash
  const tipSet = new Set<string>();
  const tips: Array<{ tipIdx: number; localHash: string }> = [];
  for (const c of commits) {
    const hasRemoteRef = c.refs.some(r => r.type === 'remote-branch');
    const hasLocalRef = c.refs.some(r => r.type === 'branch' || r.type === 'head' || r.type === 'tag');
    if (!hasRemoteRef || hasLocalRef) continue;

    for (const r of c.refs) {
      if (r.type !== 'remote-branch') continue;
      const fullRemoteName = `${r.remote}/${r.name}`;
      const localHash = upstreamMap.get(fullRemoteName) ?? localBranchMap.get(r.name);
      if (localHash && localHash !== c.hash) {
        tipSet.add(c.hash);
        const idx = hashIndex.get(c.hash);
        if (idx !== undefined) tips.push({ tipIdx: idx, localHash });
        break;
      }
    }
  }

  // For each remote tip, BFS through parents stopping at the corresponding local branch's ancestors
  const allSet = new Set<string>();
  const ancestorCache = new Map<string, Set<string>>();

  for (const { tipIdx, localHash } of tips) {
    // Get or compute ancestors of the corresponding local branch
    let localAncestors = ancestorCache.get(localHash);
    if (!localAncestors) {
      localAncestors = new Set([localHash]);
      const q: number[] = [];
      const li = hashIndex.get(localHash);
      if (li !== undefined) q.push(li);
      let qHead = 0;
      while (qHead < q.length) {
        const idx = q[qHead++];
        for (const ph of commits[idx].parents) {
          if (!localAncestors.has(ph)) {
            localAncestors.add(ph);
            const pi = hashIndex.get(ph);
            if (pi !== undefined) q.push(pi);
          }
        }
      }
      ancestorCache.set(localHash, localAncestors);
    }

    // BFS from remote tip, stop at local branch ancestors
    allSet.add(commits[tipIdx].hash);
    const queue = [tipIdx];
    let qHead = 0;
    while (qHead < queue.length) {
      const idx = queue[qHead++];
      for (const parentHash of commits[idx].parents) {
        if (allSet.has(parentHash) || localAncestors.has(parentHash)) continue;
        allSet.add(parentHash);
        const pi = hashIndex.get(parentHash);
        if (pi !== undefined) queue.push(pi);
      }
    }
  }

  return { tipSet, allSet };
}

// ── Local-only detection ──

function buildPushedSet(commits: Commit[], hashIndex: Map<string, number>): Set<string> {
  const pushed = new Set<string>();
  const queue: number[] = [];

  // Start from commits that have remote-branch refs
  for (let i = 0; i < commits.length; i++) {
    if (commits[i].refs.some(r => r.type === 'remote-branch')) {
      if (!pushed.has(commits[i].hash)) {
        pushed.add(commits[i].hash);
        queue.push(i);
      }
    }
  }

  // BFS through parents
  let qHead = 0;
  while (qHead < queue.length) {
    const idx = queue[qHead++];
    for (const parentHash of commits[idx].parents) {
      if (!pushed.has(parentHash)) {
        pushed.add(parentHash);
        const pi = hashIndex.get(parentHash);
        if (pi !== undefined) queue.push(pi);
      }
    }
  }

  return pushed;
}

function pickColor(unsolved: PathHelper[], overflow: { n: number }): number {
  // Track used colors in a bitmask (palette is < 32 colors) instead of allocating an
  // array + Set on every call. O(lanes), allocation-free. This runs once per new
  // branch head and per merge parent, so it adds up on graphs with many lanes.
  let mask = 0;
  for (let j = 0; j < unsolved.length; j++) {
    const c = unsolved[j].path.color;
    if (c >= 0 && c < 32) mask |= 1 << c;
  }
  for (let i = 0; i < COLOR_PALETTE.length; i++) {
    if ((mask & (1 << i)) === 0) return i;
  }
  // All palette colors are in use by simultaneously-active lanes (more lanes
  // than colors). Keep cycling through the palette instead of always returning
  // 0, so overflow lanes stay visually distinct rather than all turning blue.
  return overflow.n++ % COLOR_PALETTE.length;
}

// ── Main parse function (SourceGit CommitGraph.Parse port) ──

export function buildFullGraph(
  commits: Commit[],
  branches: BranchInfo[] = [],
  resolveBranchColor?: (refName: string) => string | undefined,
  options: BuildGraphOptions = {},
): FullGraphData {
  const UNIT_W = 12;
  const HALF_W = 6;
  const UNIT_H = 1;
  const HALF_H = 0.5;

  const result: FullGraphData = {
    paths: [],
    links: [],
    dots: [],
    commitLeftMargin: [],
  };

  const unsolved: PathHelper[] = [];
  const ended: PathHelper[] = [];
  // Rotating fallback index for pickColor: advances each time the palette is
  // fully in use so overflow lanes cycle through colors instead of all reusing 0.
  const colorOverflow = { n: 0 };
  // Track the rail (PathHelper) each dot sits on so we can backfill the dot's
  // pattern color after the loop. A rail's override may be set by a tip that
  // appears lower on the rail than commits already processed top-to-bottom;
  // the path object is recolored retroactively, but the dots above it were
  // already snapshotted, so we resolve them once the loop has finished.
  const dotPaths: (PathHelper | null)[] = [];
  // Index `unsolved` by `.next` for O(1) merge-parent lookup. Matches `.find()`
  // "first wins" semantics: if multiple paths share the same `next`, the
  // earliest-inserted one is kept in the map.
  const nextMap = new Map<string, PathHelper>();
  const trackNext = (l: PathHelper) => { if (!nextMap.has(l.next)) nextMap.set(l.next, l); };
  const untrackNext = (l: PathHelper) => { if (nextMap.get(l.next) === l) nextMap.delete(l.next); };
  let offsetY = -HALF_H;
  // Build the hash→index map once and share it across the two reachability
  // passes below instead of letting each rebuild its own O(n) copy.
  const hashIndex = new Map<string, number>();
  for (let i = 0; i < commits.length; i++) {
    hashIndex.set(commits[i].hash, i);
  }
  const { tipSet: remoteTipSet, allSet: remoteOnlySet } = buildRemoteOnlyData(commits, branches, hashIndex);
  const pushedSet = buildPushedSet(commits, hashIndex);

  // Map each commit that is a (local or remote) branch tip to its pattern color.
  // First matching ref on a commit wins; the resolver enforces config-order priority.
  const tipColorMap = new Map<string, string>();
  if (resolveBranchColor) {
    for (const commit of commits) {
      for (const ref of commit.refs) {
        if (ref.type !== 'branch' && ref.type !== 'remote-branch') continue;
        const c = resolveBranchColor(ref.name);
        if (c) { tipColorMap.set(commit.hash, c); break; }
      }
    }
  }

  // Next lane slot for an existing rail. When rails to its left end, a rail
  // slides left at most one lane per row instead of jumping the whole gap in a
  // single row: a multi-lane jump squeezes the curve almost flat, and every
  // rail jumping in the same row piles into one horizontal band (#84).
  const nextLaneX = (offsetX: number, l: PathHelper) =>
    Math.max(offsetX + UNIT_W, l.lastX - UNIT_W);
  // Lane slot for the rail that carries this row's commit. While the rails to
  // its left are still sliding it holds its column, so its commits stay in a
  // straight line instead of stepping left one lane per row with a wiggle at
  // each node; once they have settled it moves to its compact slot in one go,
  // so a lone rail never stays stranded on the right.
  const commitLaneX = (offsetX: number, compactX: number, l: PathHelper) =>
    offsetX + UNIT_W === compactX ? compactX : Math.max(offsetX + UNIT_W, l.lastX);

  for (const commit of commits) {
    let major: PathHelper | null = null;
    offsetY += UNIT_H;

    let offsetX = 4 - HALF_W;
    // Where offsetX would be if every rail so far sat in its compact slot.
    let compactX = offsetX;
    const maxOffsetOld = unsolved.length > 0 ? unsolved[unsolved.length - 1].lastX : offsetX + UNIT_W;

    for (const l of unsolved) {
      if (l.next === commit.hash) {
        if (major === null) {
          compactX += UNIT_W;
          offsetX = commitLaneX(offsetX, compactX, l);
          major = l;
          if (commit.parents.length > 0) {
            untrackNext(major);
            major.next = commit.parents[0];
            trackNext(major);
            major.goto(offsetX, offsetY, HALF_H);
            // Nothing reachable has a reflog-only parent, so a rail only ever
            // turns from reflog-only to reachable, at its first reachable commit.
            if (major.path.unreachable && !commit.unreachable) result.paths.push(major.restart());
          } else {
            major.end(offsetX, offsetY, HALF_H);
            ended.push(l);
          }
        } else {
          l.end(major.lastX, offsetY, HALF_H);
          ended.push(l);
        }
      } else {
        compactX += UNIT_W;
        offsetX = nextLaneX(offsetX, l);
        l.pass(offsetX, offsetY, HALF_H);
      }
    }

    // Remove ended paths in a single O(n) pass
    if (ended.length > 0) {
      const toRemove = new Set(ended);
      let w = 0;
      for (let r = 0; r < unsolved.length; r++) {
        if (!toRemove.has(unsolved[r])) unsolved[w++] = unsolved[r];
      }
      unsolved.length = w;
      for (const e of ended) untrackNext(e);
      ended.length = 0;
    }

    // New branch head
    if (major === null) {
      offsetX += UNIT_W;
      if (commit.parents.length > 0) {
        major = new PathHelper(commit.parents[0], pickColor(unsolved, colorOverflow), { x: offsetX, y: offsetY });
        if (commit.unreachable) major.path.unreachable = true;
        unsolved.push(major);
        trackNext(major);
        result.paths.push(major.path);
      }
    }

    // Pattern color: recolor this commit's rail. The tip sets it once; first set
    // wins so the topmost tip on a shared rail takes precedence.
    if (major && tipColorMap.size > 0 && major.path.colorOverride === undefined) {
      const override = tipColorMap.get(commit.hash);
      if (override) major.path.colorOverride = override;
    }

    // Dot
    const position = { x: major?.lastX ?? offsetX, y: offsetY };
    const dotColor = major?.path.color ?? 0;
    // For parentless (root) commits major is null and carries no path; fall back to tipColorMap.
    const dotColorOverride = major?.path.colorOverride ?? tipColorMap.get(commit.hash);
    const isRemoteOnly = remoteOnlySet.has(commit.hash);
    const isLocalOnly = !pushedSet.has(commit.hash);
    let dotType: GraphDot['type'] = 'default';
    if (commit.refs.some(r => r.type === 'head')) dotType = 'head';
    else if (commit.parents.length > 1) dotType = 'merge';
    const dot: GraphDot = { center: position, color: dotColor, colorOverride: dotColorOverride, type: dotType, localOnly: isLocalOnly, remoteTip: isRemoteOnly };
    const fold = options.foldState?.get(commit.hash);
    if (fold) dot.fold = fold;
    if (commit.unreachable) dot.unreachable = true;
    result.dots.push(dot);
    dotPaths.push(major);

    // Merge parents - skip for remote-tip commits unless they are merge commits
    if (!remoteTipSet.has(commit.hash) || commit.parents.length > 1) {
      for (let j = 1; j < commit.parents.length; j++) {
        const parentHash = commit.parents[j];
        const parent = nextMap.get(parentHash);

        if (parent) {
          // Existing path → create link
          const link: GraphLink = {
            start: position,
            end: { x: parent.lastX, y: offsetY + HALF_H },
            control: { x: parent.lastX, y: position.y },
            color: parent.path.color,
            colorOverride: parent.path.colorOverride,
          };
          if (commit.unreachable) link.unreachable = true;
          result.links.push(link);
        } else {
          // New path for merge parent
          offsetX += UNIT_W;
          const l = new PathHelper(parentHash, pickColor(unsolved, colorOverflow), position, { x: offsetX, y: position.y + HALF_H });
          if (commit.unreachable) l.path.unreachable = true;
          unsolved.push(l);
          trackNext(l);
          result.paths.push(l.path);
        }
      }
    }

    result.commitLeftMargin.push(Math.max(offsetX, maxOffsetOld) + HALF_W + 2);
  }

  // Backfill dot overrides from each rail's final color. Dots are 1:1 with
  // commits in order; a dot on a rail whose override was set after the dot was
  // created (a tip lower on the same rail) now picks up the rail color, so the
  // node matches its line. Root commits (no rail) fall back to tipColorMap.
  for (let i = 0; i < result.dots.length; i++) {
    const override = dotPaths[i]?.path.colorOverride ?? tipColorMap.get(commits[i].hash);
    if (override) result.dots[i].colorOverride = override;
  }

  // End remaining paths at the bottom of the graph. End them on their own rail
  // (path.lastX) rather than on their position in the `unsolved` array — the two
  // only coincidentally line up, so the array-index form bent the trailing line
  // sideways when they didn't.
  for (let i = 0; i < unsolved.length; i++) {
    const path = unsolved[i];
    const endY = (commits.length - 0.5) * UNIT_H;
    if (path.path.points.length === 1 && Math.abs(path.path.points[0].y - endY) < 0.0001) continue;
    path.end(path.lastX, endY + HALF_H, HALF_H);
  }

  return result;
}

// ── Legacy adapter: convert FullGraphData to GraphNode[] for existing rendering ──

export function buildGraphFromFullData(commits: Commit[], full: FullGraphData): GraphNode[] {
  const nodes: GraphNode[] = [];
  const hashIndex = new Map<string, number>();
  for (let i = 0; i < commits.length; i++) {
    hashIndex.set(commits[i].hash, i);
  }
  for (let i = 0; i < commits.length; i++) {
    const dot = full.dots[i];
    const commit = commits[i];
    const color = COLOR_PALETTE[dot.color % COLOR_PALETTE.length];
    const parentConns: ParentConnection[] = [];
    for (let pi = 0; pi < commit.parents.length; pi++) {
      const parentIdx = hashIndex.get(commit.parents[pi]) ?? -1;
      if (parentIdx === -1) continue;
      const parentDot = full.dots[parentIdx];
      const pColor = COLOR_PALETTE[parentDot.color % COLOR_PALETTE.length];
      parentConns.push({
        hash: commit.parents[pi],
        column: parentDot.center.x,
        color: pi === 0 ? color : pColor,
      });
    }
    nodes.push({
      commit: commit.hash,
      column: dot.center.x,
      color,
      parents: parentConns,
    });
  }
  return nodes;
}

export function buildGraph(commits: Commit[], branches: BranchInfo[] = []): GraphNode[] {
  return buildGraphFromFullData(commits, buildFullGraph(commits, branches));
}
