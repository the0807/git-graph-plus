import { NO_DOTS, type GraphDots } from '../../../src/git/graph-dots';
import type { Commit, CommitGraphData } from './types';

/** What a graph looks like: its commits with their badges, and its lanes. */
type GraphLook = Required<Pick<CommitGraphData, 'commits' | 'dots' | 'commitLeftMargin'>>;

const sameRefs = (a: Commit['refs'], b: Commit['refs']) => a.length === b.length
  && a.every((ref, i) => ref.name === b[i].name && ref.type === b[i].type && ref.remote === b[i].remote);

function sameDot(a: GraphDots, b: GraphDots, row: number): boolean {
  const mark = a.marks[row], other = b.marks[row];
  return a.x[row] === b.x[row] && a.color[row] === b.color[row]
    && mark?.colorOverride === other?.colorOverride && mark?.type === other?.type && mark?.fold === other?.fold;
}

/** Whether a new log draws the graph that is there, as most refreshes do. The
 *  lines need no look: they follow from the commits, their lanes and colors. */
export function sameGraph(shown: GraphLook, data: CommitGraphData): boolean {
  return shown.commits.length === data.commits.length && shown.commits.every((commit, i) => {
    const next = data.commits[i];
    return commit.hash === next.hash && sameRefs(commit.refs, next.refs)
      && sameDot(shown.dots, data.dots ?? NO_DOTS, i) && shown.commitLeftMargin[i] === data.commitLeftMargin?.[i];
  });
}
