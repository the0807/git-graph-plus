import { packCommits, unpackCommits, type CommitColumns } from './commit-columns';
import type { Commit, PersonInfo } from './types';

// Used by the webview too, so this module must stay free of vscode and Node
// imports.

/** How one list of commits follows from another. */
export interface CommitChanges {
  /** The new list in runs, two numbers each: the row in the old list a run
   *  starts at, or ADDED for the next of `added`, and how many rows it has. */
  runs: number[];
  added: CommitColumns;
}

const ADDED = -1;

const samePerson = (a: PersonInfo, b: PersonInfo): boolean => a.name === b.name && a.email === b.email && a.date === b.date;
const sameJson = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Whether nothing of a commit changed. Its hash alone doesn't tell: refs move,
 *  a stash or .mailmap changes what is shown, and a row of changes has no hash. */
function sameCommit(a: Commit, b: Commit): boolean {
  return a === b || (
    a.hash === b.hash && a.abbreviatedHash === b.abbreviatedHash && a.subject === b.subject && a.body === b.body
    && samePerson(a.author, b.author) && samePerson(a.committer, b.committer)
    && a.parents.length === b.parents.length && a.parents.every((parent, i) => parent === b.parents[i])
    && a.refs.length === b.refs.length && (a.refs.length === 0 || sameJson(a.refs, b.refs))
    && !!a.unreachable === !!b.unreachable && sameJson(a.uncommitted, b.uncommitted)
  );
}

export function commitChanges(before: readonly Commit[], after: readonly Commit[]): CommitChanges {
  const runs: number[] = [];
  const added: Commit[] = [];
  // Most lists go on where they were, so few commits have to be looked up.
  let rows: Map<string, number> | undefined;
  const rowOf = (hash: string): number | undefined => (rows ??= new Map(before.map((c, row) => [c.hash, row]))).get(hash);
  let next = 0;
  for (const commit of after) {
    const row = before[next]?.hash === commit.hash ? next : rowOf(commit.hash);
    const kept = row !== undefined && sameCommit(before[row], commit);
    const last = runs.length - 2;
    if (last >= 0 && (kept ? runs[last] !== ADDED && runs[last] + runs[last + 1] === row : runs[last] === ADDED)) runs[last + 1]++;
    else runs.push(kept ? row : ADDED, 1);
    if (!kept) added.push(commit);
    if (row !== undefined) next = row + 1;
  }
  return { runs, added: packCommits(added) };
}

export function applyChanges(before: readonly Commit[], { runs, added }: CommitChanges): Commit[] {
  const others = unpackCommits(added);
  const after: Commit[] = [];
  let used = 0;
  for (let i = 0; i < runs.length; i += 2) {
    const [start, count] = [runs[i], runs[i + 1]];
    const [from, at] = start === ADDED ? [others, used] : [before, start];
    for (let row = at; row < at + count; row++) after.push(from[row]);
    if (start === ADDED) used += count;
  }
  return after;
}
