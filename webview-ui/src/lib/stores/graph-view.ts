import { resetToFresh } from './reset-store';

/** A row at the top of the graph, and how many pixels of it are scrolled past. */
export interface GraphAnchor {
  hash: string;
  offset: number;
}

/**
 * Where the graph was left. Another tab or the details panel in full takes the
 * graph's place, so the component is gone meanwhile: what the next one needs to
 * go on from is kept here. Not reactive: it is read as the graph mounts.
 */
class GraphViewStore {
  /** The row scrolled to; null at the top, where new commits are to show. */
  anchor: GraphAnchor | null = null;
  // The jumps already made, so that a new component doesn't make them again.
  searchHash: string | null = null;
  revealNonce = 0;
  headJumpNonce = 0;

  /** The next log is the same graph seen another way, to be moved to. */
  morph = false;
  /** Whether the log shown was asked for with the reflog's commits. */
  reflogShown = false;

  /** Back to a new store's state, for test isolation only. */
  reset(): void {
    resetToFresh(this, new GraphViewStore());
  }
}

export const graphViewStore = new GraphViewStore();
