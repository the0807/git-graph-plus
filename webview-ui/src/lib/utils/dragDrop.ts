import type { MergeMode } from '../../../../src/utils/modal-defaults';
import type { DirtyPayload } from './dirty-payload';

export type DropResolution =
  | { kind: 'ignore' }
  | { kind: 'menu'; source: string; target: string };

/**
 * Decide what a branch-label drop should do. Pure: no DOM, no stores.
 * Both ends must be local branches; same-branch is a no-op. Dirty handling is
 * decided by the caller (no longer blocked here).
 */
export function resolveDrop(
  source: string,
  target: string,
  localBranchNames: ReadonlySet<string>,
): DropResolution {
  if (!source || !target) return { kind: 'ignore' };
  if (!localBranchNames.has(source) || !localBranchNames.has(target)) return { kind: 'ignore' };
  if (source === target) return { kind: 'ignore' };
  return { kind: 'menu', source, target };
}

/** Pointer travel (px) before a press on a branch label turns into a drag. */
export const DRAG_THRESHOLD_PX = 4;

/**
 * Whether the pointer has moved far enough from where it was pressed to start a
 * drag, so a plain click / double-click on a label never begins one.
 */
export function exceedsDragThreshold(x0: number, y0: number, x: number, y: number): boolean {
  return Math.hypot(x - x0, y - y0) >= DRAG_THRESHOLD_PX;
}

/** Height (px) of the band at the top/bottom edge that auto-scrolls during a drag. */
export const AUTO_SCROLL_ZONE_PX = 40;
/** Fastest auto-scroll step (px per frame), reached at or past the edge. */
export const AUTO_SCROLL_MAX_STEP = 10;

/**
 * Vertical scroll step (px per frame) for a drag whose pointer is at `y`, given
 * the scroll container's top/bottom edges. Negative scrolls up, 0 means the
 * pointer is outside the edge bands. Speed grows linearly toward the edge and
 * stays at the maximum once the pointer leaves the container.
 */
export function autoScrollStep(
  y: number,
  top: number,
  bottom: number,
  zone: number = AUTO_SCROLL_ZONE_PX,
  maxStep: number = AUTO_SCROLL_MAX_STEP,
): number {
  // Shrink the bands on a very short viewport so they never overlap.
  const z = Math.min(zone, (bottom - top) / 2);
  if (z <= 0) return 0;
  if (y < top + z) return -Math.ceil(maxStep * Math.min(1, (top + z - y) / z));
  if (y > bottom - z) return Math.ceil(maxStep * Math.min(1, (y - (bottom - z)) / z));
  return 0;
}

/** A rebase or merge of one local branch with another, run without a modal. */
export type DragAction = { source: string; target: string } & ({ op: 'rebase' } | { op: 'merge'; mode: MergeMode });

export function dragMessage(action: DragAction, dirty: DirtyPayload = {}) {
  const { source, target } = action;
  return action.op === 'rebase'
    ? { type: 'dragRebase' as const, payload: { source, target, ...dirty } }
    : { type: 'dragMerge' as const, payload: { source, target, mode: action.mode, ...dirty } };
}
