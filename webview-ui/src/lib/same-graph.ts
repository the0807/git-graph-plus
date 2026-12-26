import type { Commit, CommitGraphData, GraphDotData } from './types';

/** What a graph looks like: its commits with their badges, and its lanes. */
type GraphLook = Required<Pick<CommitGraphData, 'commits' | 'dots' | 'commitLeftMargin'>>;

const sameRefs = (a: Commit['refs'], b: Commit['refs']) => a.length === b.length
  && a.every((ref, i) => ref.name === b[i].name && ref.type === b[i].type && ref.remote === b[i].remote);

const sameDot = (a: GraphDotData | undefined, b: GraphDotData | undefined) => a?.center.x === b?.center.x
  && a?.color === b?.color && a?.colorOverride === b?.colorOverride && a?.type === b?.type && a?.fold === b?.fold;

/** Whether a new log draws the graph that is there, as most refreshes do. The
 *  lines need no look: they follow from the commits, their lanes and colors. */
export function sameGraph(shown: GraphLook, data: CommitGraphData): boolean {
  return shown.commits.length === data.commits.length && shown.commits.every((commit, i) => {
    const next = data.commits[i];
    return commit.hash === next.hash && sameRefs(commit.refs, next.refs)
      && sameDot(shown.dots[i], data.dots?.[i]) && shown.commitLeftMargin[i] === data.commitLeftMargin?.[i];
  });
}
