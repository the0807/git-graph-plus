// Graph layout algorithm ported from SourceGit (https://github.com/sourcegit-scm/sourcegit)
// Copyright (c) SourceGit contributors, licensed under MIT License.

import { LANE_WIDTH } from './graph-paths';
import type { Commit, FoldState, GraphDotData, GraphLinkData, GraphPathData } from './types';
import { DEFAULT_GRAPH_COLORS } from './graph-colors';
import { pinnedLanes, type PinnedBranch } from './pinned-lanes';

/** Lanes take color indexes from the built-in palette's size; the webview
 *  maps each index onto the user's palette. */
const PALETTE_SIZE = DEFAULT_GRAPH_COLORS.length;

// ── SourceGit-faithful data structures ──

interface BuildGraphOptions {
  foldState?: ReadonlyMap<string, FoldState>;
  /** The branches kept in the leftmost lanes, in that order. */
  pinnedBranches?: readonly PinnedBranch[];
}

export interface FullGraphData {
  paths: GraphPathData[];
  links: GraphLinkData[];
  dots: GraphDotData[];
  /** Per-commit left margin (X of content start) */
  commitLeftMargin: number[];
}

/** The layout of a graph with no commits. */
export function emptyGraph(): FullGraphData {
  return { paths: [], links: [], dots: [], commitLeftMargin: [] };
}

// ── PathHelper (exact SourceGit port) ──
class PathHelper {
  path: GraphPathData;
  next: string;
  lastX: number;
  private lastY: number;
  private endY: number = 0;
  /** Where in `points` the last point of the most recent left slide made by
   *  pass() ends; 0 without one. */
  private slideEnd = 0;
  /** A pinned branch's lane that no commit has reached yet: it keeps its
   *  column free, and nothing is drawn. */
  private reserved = false;

  constructor(next: string, color: number, start: { x: number; y: number }, to?: { x: number; y: number }) {
    this.next = next;
    this.path = { points: [], color };

    if (to) {
      this.lastX = to.x;
      this.lastY = to.y;
      this.path.points.push(start.x, start.y, to.x, to.y);
      this.endY = to.y;
    } else {
      this.lastX = start.x;
      this.lastY = start.y;
      this.path.points.push(start.x, start.y);
      this.endY = start.y;
    }
  }

  /** Keep the lane at `x` for the branch whose rail starts at commit `next`. */
  static reserve(next: string, color: number, x: number): PathHelper {
    const rail = new PathHelper(next, color, { x, y: 0 });
    rail.path.points = [];
    rail.reserved = true;
    return rail;
  }

  /** Start drawing a reserved lane, at its first commit or, with `from`, at
   *  the merge above that joins it. */
  begin(x: number, y: number, from?: { x: number; y: number }): void {
    this.reserved = false;
    this.path.points = from ? [from.x, from.y, x, y] : [x, y];
    this.lastX = x;
    this.lastY = y;
    this.endY = y;
  }

  /**
   * Moving left to x right after the rail turned right into this row (a new
   * merge lane opened while the lanes beside it slide): retarget that right
   * turn to x instead of overshooting and hooking back (#84 follow-up).
   * Returns false when the tail is not such a turn.
   */
  private retargetRightTurn(x: number, y: number, halfH: number, endY: number): boolean {
    const points = this.path.points;
    const n = points.length;
    if (n < 4) return false;
    const prevX = points[n - 4], tailX = points[n - 2];
    if (points[n - 1] !== y - halfH || prevX >= tailX || x <= prevX) return false;
    this.dropTail();
    this.add(x, endY);
    return true;
  }

  /**
   * Make up for the rows above `y` that the rail passed straight down: the
   * layout doesn't call pass() for those. A rail that was moved in the row
   * right above is already there, or half a row further.
   */
  catchUp(y: number): void {
    this.lastY = Math.max(this.lastY, y - 1);
  }

  /** Path passes through this row without a commit */
  pass(x: number, y: number, halfH: number) {
    if (this.reserved) {
      this.lastX = x;
      return;
    }
    if (x > this.lastX) {
      this.add(this.lastX, this.lastY);
      this.add(x, y - halfH);
    } else if (x < this.lastX && this.retargetRightTurn(x, y, halfH, y + halfH)) {
      y += halfH;
    } else if (x < this.lastX) {
      const points = this.path.points;
      const n = points.length;
      if (n === this.slideEnd && n > 2 && points[n - 1] === y - halfH) {
        // Still sliding left from the row above: stretch that slide instead of
        // starting a new one, so a multi-row slide is one smooth curve rather
        // than a wiggle per row (#84).
        this.dropTail();
      } else {
        this.add(this.lastX, y - halfH);
      }
      y += halfH;
      this.add(x, y);
      this.slideEnd = points.length;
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
  restart(): GraphPathData {
    // A straight run leaves no point behind, so close the old path here first.
    this.add(this.lastX, this.lastY);
    const { color, colorOverride } = this.path;
    this.path = { points: [this.lastX, this.lastY], color };
    if (colorOverride !== undefined) this.path.colorOverride = colorOverride;
    this.endY = this.lastY;
    this.slideEnd = 0;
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

  /** Take back the last point, of at least two. */
  private dropTail(): void {
    const { points } = this.path;
    if (points.length === this.slideEnd) this.slideEnd = 0;
    points.length -= 2;
    this.endY = points[points.length - 1];
  }

  private add(x: number, y: number) {
    if (this.endY < y) {
      this.path.points.push(x, y);
      this.endY = y;
    }
  }
}

/**
 * The rails that go on below the current row, from left to right. What the
 * layout reads of every rail in every row (the commit it leads to, its X) is
 * also kept in plain number arrays: a large history has over a thousand rails
 * side by side, and nearly all of them just go straight down.
 */
class Lanes {
  readonly rails: PathHelper[] = [];
  /** Each rail's next commit, as its row; -1 for one that isn't loaded. */
  readonly nextRow: number[] = [];
  /** Each rail's `lastX`. */
  readonly x: number[] = [];
  /** How many rails have each color. */
  private readonly colorUse = new Array<number>(PALETTE_SIZE).fill(0);
  /** Advances each time all colors are taken, see pickColor(). */
  private overflow = 0;

  constructor(private readonly rowOf: ReadonlyMap<string, number>) {}

  push(rail: PathHelper): void {
    this.rails.push(rail);
    this.nextRow.push(this.rowOf.get(rail.next) ?? -1);
    this.x.push(rail.lastX);
    this.colorUse[rail.path.color]++;
  }

  /** The rail at `i` was moved or leads to another commit now. */
  update(i: number): void {
    this.nextRow[i] = this.rowOf.get(this.rails[i].next) ?? -1;
    this.x[i] = this.rails[i].lastX;
  }

  /** Remove the rails at these indexes, given in ascending order. */
  remove(indexes: readonly number[]): void {
    const { rails, nextRow, x } = this;
    let to = indexes[0];
    let skip = 0;
    for (let from = to; from < rails.length; from++) {
      if (from === indexes[skip]) {
        skip++;
        this.colorUse[rails[from].path.color]--;
        continue;
      }
      rails[to] = rails[from];
      nextRow[to] = nextRow[from];
      x[to] = x[from];
      to++;
    }
    rails.length = nextRow.length = x.length = to;
  }

  /** The first color no rail has. */
  pickColor(): number {
    const free = this.colorUse.indexOf(0);
    // All palette colors are in use by simultaneously-active lanes (more lanes
    // than colors). Keep cycling through the palette instead of always returning
    // 0, so overflow lanes stay visually distinct rather than all turning blue.
    return free >= 0 ? free : this.overflow++ % PALETTE_SIZE;
  }
}

// ── Main parse function (SourceGit CommitGraph.Parse port) ──

export function buildFullGraph(
  commits: Commit[],
  resolveBranchColor?: (refName: string) => string | undefined,
  options: BuildGraphOptions = {},
): FullGraphData {
  const UNIT_W = LANE_WIDTH;
  // How far a rail moves left in one row, at most (see nextLaneX).
  const MAX_SLIDE = 2 * UNIT_W;
  const HALF_W = 6;
  const UNIT_H = 1;
  const HALF_H = 0.5;

  const result: FullGraphData = {
    paths: [],
    links: [],
    dots: [],
    commitLeftMargin: [],
  };

  const rowOf = new Map<string, number>();
  // A commit can be listed twice (a branch on a stash's commit, which also has
  // its stash row): it goes by its first row.
  commits.forEach(({ hash }, row) => { if (!rowOf.has(hash)) rowOf.set(hash, row); });
  const unsolved = new Lanes(rowOf);
  /** Indexes of the rails that end at the current row. */
  const ended: number[] = [];
  // Track the rail (PathHelper) each dot sits on so we can backfill the dot's
  // pattern color after the loop. A rail's override may be set by a tip that
  // appears lower on the rail than commits already processed top-to-bottom;
  // the path object is recolored retroactively, but the dots above it were
  // already snapshotted, so we resolve them once the loop has finished.
  const dotPaths: (PathHelper | null)[] = [];
  /** The rail each merge link joins, for the same backfill. */
  const linkPaths: PathHelper[] = [];
  // Index `unsolved` by `.next` for O(1) merge-parent lookup. Matches `.find()`
  // "first wins" semantics: if multiple paths share the same `next`, the
  // earliest-inserted one is kept in the map.
  const nextMap = new Map<string, PathHelper>();
  const trackNext = (l: PathHelper) => { if (!nextMap.has(l.next)) nextMap.set(l.next, l); };
  const untrackNext = (l: PathHelper) => { if (nextMap.get(l.next) === l) nextMap.delete(l.next); };
  let offsetY = -HALF_H;

  // Pinned branches: their lanes come first in `unsolved` from the top row on,
  // so where several rails meet, theirs goes on and the others join it.
  /** The lanes not drawn yet, by the commit they start at. */
  const reserved = new Map<string, PathHelper>();
  const pinned = pinnedLanes(commits, options.pinnedBranches ?? []);
  for (const start of pinned.starts) {
    const lane = PathHelper.reserve(start, unsolved.pickColor(), 4 - HALF_W + UNIT_W * (unsolved.rails.length + 1));
    unsolved.push(lane);
    reserved.set(start, lane);
  }
  /** Take the lane reserved for `hash`, which gets drawn now. */
  const takeReserved = (hash: string): PathHelper | undefined => {
    const lane = reserved.get(hash);
    if (lane) reserved.delete(hash);
    return lane;
  };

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
  // slides left at most two lanes per row instead of jumping the whole gap in a
  // single row: a longer jump squeezes the curve almost flat, and every rail
  // jumping in the same row piles into one horizontal band (#84). One lane per
  // row never catches up in a repository where a branch ends every few rows:
  // its rails drift apart in slants dozens of rows long.
  const nextLaneX = (offsetX: number, lastX: number) =>
    Math.max(offsetX + UNIT_W, lastX - MAX_SLIDE);
  // Lane slot for the rail that carries this row's commit. While the rails to
  // its left are still sliding it holds its column, so its commits stay in a
  // straight line instead of stepping left row by row with a wiggle at
  // each node; once they have settled it moves to its compact slot in one go,
  // so a lone rail never stays stranded on the right.
  const commitLaneX = (offsetX: number, compactX: number, l: PathHelper) =>
    offsetX + UNIT_W === compactX ? compactX : Math.max(offsetX + UNIT_W, l.lastX);

  for (const commit of commits) {
    const row = rowOf.get(commit.hash);
    let major: PathHelper | null = null;
    offsetY += UNIT_H;

    let offsetX = 4 - HALF_W;
    const { rails, nextRow, x: laneX } = unsolved;
    const maxOffsetOld = rails.length > 0 ? laneX[rails.length - 1] : offsetX + UNIT_W;

    for (let i = 0; i < rails.length; i++) {
      if (nextRow[i] === row) {
        const l = rails[i];
        l.catchUp(offsetY);
        if (major === null) {
          // Where the rail would be if every rail up to it sat in its compact
          // slot. The rails that end here come after it, so all count.
          const compactX = 4 - HALF_W + UNIT_W * (i + 1);
          offsetX = commitLaneX(offsetX, compactX, l);
          major = l;
          if (takeReserved(commit.hash)) {
            l.begin(offsetX, offsetY);
            if (commit.unreachable) l.path.unreachable = true;
            if (commit.parents.length > 0) result.paths.push(l.path);
          }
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
            ended.push(i);
          }
          unsolved.update(i);
        } else {
          l.end(major.lastX, offsetY, HALF_H);
          ended.push(i);
        }
      } else {
        const lastX = laneX[i];
        offsetX = nextLaneX(offsetX, lastX);
        // Most rails go straight down, which leaves nothing to draw.
        if (offsetX !== lastX) {
          const l = rails[i];
          l.catchUp(offsetY);
          l.pass(offsetX, offsetY, HALF_H);
          laneX[i] = offsetX;
        }
      }
    }

    if (ended.length > 0) {
      for (const i of ended) untrackNext(rails[i]);
      unsolved.remove(ended);
      ended.length = 0;
    }

    // New branch head
    if (major === null) {
      offsetX += UNIT_W;
      if (commit.parents.length > 0) {
        major = new PathHelper(commit.parents[0], unsolved.pickColor(), { x: offsetX, y: offsetY });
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
    let dotType: GraphDotData['type'] = 'default';
    if (commit.refs.some(r => r.type === 'head')) dotType = 'head';
    else if (commit.parents.length > 1) dotType = 'merge';
    const dot: GraphDotData = { center: position, color: dotColor, colorOverride: dotColorOverride, type: dotType };
    const fold = options.foldState?.get(commit.hash);
    if (fold) dot.fold = fold;
    if (pinned.marked.has(commit.hash)) dot.pinned = true;
    if (commit.unreachable) dot.unreachable = true;
    if (commit.uncommitted) dot.uncommitted = true;
    result.dots.push(dot);
    dotPaths.push(major);

    // Merge parents
    for (let j = 1; j < commit.parents.length; j++) {
      const parentHash = commit.parents[j];
      const parent = nextMap.get(parentHash);
      const lane = parent ? undefined : takeReserved(parentHash);

      if (lane) {
        // The first merge of a pinned branch draws its lane from here down.
        lane.begin(lane.lastX, position.y + HALF_H, position);
        if (commit.unreachable) lane.path.unreachable = true;
        trackNext(lane);
        result.paths.push(lane.path);
      } else if (parent) {
        // Existing path → create link
        const link: GraphLinkData = {
          start: position,
          end: { x: parent.lastX, y: offsetY + HALF_H },
          control: { x: parent.lastX, y: position.y },
          color: parent.path.color,
        };
        if (commit.unreachable) link.unreachable = true;
        result.links.push(link);
        linkPaths.push(parent);
      } else {
        // New path for merge parent
        offsetX += UNIT_W;
        const l = new PathHelper(parentHash, unsolved.pickColor(), position, { x: offsetX, y: position.y + HALF_H });
        if (commit.unreachable) l.path.unreachable = true;
        unsolved.push(l);
        trackNext(l);
        result.paths.push(l.path);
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
  // A merge link takes the color of the rail it joins.
  for (let i = 0; i < result.links.length; i++) {
    const override = linkPaths[i].path.colorOverride;
    if (override) result.links[i].colorOverride = override;
  }

  // End remaining paths at the bottom of the graph. End them on their own rail
  // (path.lastX) rather than on their position in the `unsolved` array — the two
  // only coincidentally line up, so the array-index form bent the trailing line
  // sideways when they didn't.
  for (const path of unsolved.rails) {
    const endY = (commits.length - 0.5) * UNIT_H;
    if (path.path.points.length === 2 && Math.abs(path.path.points[1] - endY) < 0.0001) continue;
    path.end(path.lastX, endY + HALF_H, HALF_H);
  }

  return result;
}
