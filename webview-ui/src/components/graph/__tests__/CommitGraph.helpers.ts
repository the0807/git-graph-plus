import { render, fireEvent } from '@testing-library/svelte';
import { type ComponentProps } from 'svelte';
import CommitGraph from '../CommitGraph.svelte';
import { LANE_START, LANE_WIDTH, packPaths } from '../../../../../src/git/graph-paths';
import type { Commit, CommitGraphData } from '../../../lib/types';

/** Points given by lane and row. */
export const lanes = (...points: number[]) => points.map((v, i) => (i % 2 === 0 ? LANE_START + v * LANE_WIDTH : v));

export function renderCommitGraph(props: Partial<ComponentProps<typeof CommitGraph>> = {}) {
  return render(CommitGraph, { onLoadMore: () => {}, ...props });
}

export function makeCommit(hash: string, subject: string, parents: string[] = []): Commit {
  return {
    hash,
    abbreviatedHash: hash.slice(0, 7),
    author: { name: 'A', email: 'a@x.com', date: '2024-01-01T00:00:00+00:00' },
    committer: { name: 'A', email: 'a@x.com', date: '2024-01-01T00:00:00+00:00' },
    subject,
    body: '',
    parents,
    refs: [],
  };
}

export function makeGraphData(commits: Commit[]): CommitGraphData {
  return {
    commits,
    links: [],
    dots: { x: commits.map(() => 0), color: commits.map(() => 0), marks: {} },
    commitLeftMargin: commits.map(() => 24),
    hasMore: false,
    currentLimit: 1000,
  };
}

// Multi-lane data: one path that moves right, back left (cubic), then straight,
// one path whose final turn is left (quadratic), plus one merge link. Exercises
// every branch of the geometry builder.
export function makeStyledGraphData(): CommitGraphData {
  const commits = [
    makeCommit('h1', 'first'),
    makeCommit('h2', 'second', ['h1']),
    makeCommit('h3', 'third', ['h2']),
  ];
  return {
    commits,
    paths: packPaths([
      { points: lanes(0, 0, 2, 1, 0, 2, 0, 3), color: 0 },
      { points: lanes(1, 0, 0, 1), color: 0 },
    ]),
    links: [
      { start: { x: 0, y: 0 }, control: { x: 1, y: 0 }, end: { x: 1, y: 1 }, color: 0 },
    ],
    dots: { x: commits.map(() => 0), color: commits.map(() => 0), marks: {} },
    commitLeftMargin: commits.map(() => 24),
    hasMore: false,
    currentLimit: 1000,
  };
}

export function renderedPathDs(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<SVGPathElement>('.graph-lines path')).map(
    (p) => p.getAttribute('d') ?? '',
  );
}

// A real double-click: the browser sends two clicks (detail 1, then 2) before
// the dblclick event.
export async function doubleClick(el: HTMLElement) {
  await fireEvent.click(el, { detail: 1 });
  await fireEvent.click(el, { detail: 2 });
  await fireEvent.dblClick(el, { detail: 2 });
}
