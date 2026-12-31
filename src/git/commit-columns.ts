import type { Commit, PersonInfo, Ref } from './types';

// Used by the webview too, so this module must stay free of vscode and Node
// imports.

/** A parent: how many rows below its child it is, or its hash when it isn't listed. */
type PackedParent = number | string;

/**
 * Commits by column. As an object each, those of a long history take most of
 * the time to send a graph to the webview: the names of the fields are repeated
 * for every one, and so are its author and the hashes of its parents.
 */
export interface CommitColumns {
  /** The hashes, with a space between two. */
  hashes: string;
  /** The length of an abbreviated hash, but for those in `abbreviated`. */
  abbrev: number;
  abbreviated: Record<number, string>;
  /** Name and email of everyone, in turn. */
  people: string[];
  /** Their places in `people`. */
  authors: number[];
  committers: number[];
  /** With a space between two; the committer's is SAME where the author's is. */
  authorDates: string;
  committerDates: string;
  subjects: string[];
  /** The one parent most commits have, or the list of them. */
  parents: Array<PackedParent | PackedParent[]>;
  // What only some commits have, by row.
  bodies: Record<number, string>;
  refs: Record<number, Ref[]>;
  unreachable: number[];
  uncommitted: Record<number, NonNullable<Commit['uncommitted']>>;
}

const SAME = '=';

export function packCommits(commits: readonly Commit[]): CommitColumns {
  const people: string[] = [];
  const places = new Map<string, Map<string, number>>();
  const placeOf = ({ name, email }: PersonInfo): number => {
    let named = places.get(name);
    if (!named) places.set(name, named = new Map());
    let place = named.get(email);
    if (place === undefined) {
      place = people.length / 2;
      named.set(email, place);
      people.push(name, email);
    }
    return place;
  };

  const rows = new Map<string, number>();
  let abbrev = 0;
  commits.forEach(({ hash, abbreviatedHash: { length } }, row) => {
    rows.set(hash, row);
    if (length > 0 && (abbrev === 0 || length < abbrev)) abbrev = length;
  });

  const hashes: string[] = [], authorDates: string[] = [], committerDates: string[] = [];
  const columns: CommitColumns = {
    hashes: '', abbrev, abbreviated: {}, people, authors: [], committers: [], authorDates: '', committerDates: '',
    subjects: [], parents: [], bodies: {}, refs: {}, unreachable: [], uncommitted: {},
  };
  commits.forEach((commit, row) => {
    const { hash, author, committer, parents } = commit;
    const packParent = (parent: string): PackedParent => {
      const at = rows.get(parent);
      return at === undefined ? parent : at - row;
    };
    hashes.push(hash);
    if (commit.abbreviatedHash !== hash.slice(0, abbrev)) columns.abbreviated[row] = commit.abbreviatedHash;
    columns.authors.push(placeOf(author));
    columns.committers.push(placeOf(committer));
    authorDates.push(author.date);
    committerDates.push(committer.date === author.date ? SAME : committer.date);
    columns.subjects.push(commit.subject);
    columns.parents.push(parents.length === 1 ? packParent(parents[0]) : parents.map(packParent));
    if (commit.body) columns.bodies[row] = commit.body;
    if (commit.refs.length > 0) columns.refs[row] = commit.refs;
    if (commit.unreachable) columns.unreachable.push(row);
    if (commit.uncommitted) columns.uncommitted[row] = commit.uncommitted;
  });
  columns.hashes = hashes.join(' ');
  columns.authorDates = authorDates.join(' ');
  columns.committerDates = committerDates.join(' ');
  return columns;
}

export function unpackCommits(columns: CommitColumns): Commit[] {
  const { abbrev, abbreviated, people, authors, committers, subjects, bodies, refs, uncommitted } = columns;
  const hashes = columns.hashes.split(' ');
  const authorDates = columns.authorDates.split(' ');
  const committerDates = columns.committerDates.split(' ');
  const person = (place: number, date: string): PersonInfo => ({ name: people[place * 2], email: people[place * 2 + 1], date });
  // Not over the hashes: without commits those split into one empty one.
  const commits = subjects.map((subject, row): Commit => {
    const hash = hashes[row];
    const parentOf = (parent: PackedParent): string => (typeof parent === 'number' ? hashes[row + parent] : parent);
    const parents = columns.parents[row];
    const commit: Commit = {
      hash,
      abbreviatedHash: abbreviated[row] ?? hash.slice(0, abbrev),
      author: person(authors[row], authorDates[row]),
      committer: person(committers[row], committerDates[row] === SAME ? authorDates[row] : committerDates[row]),
      subject,
      body: bodies[row] ?? '',
      parents: Array.isArray(parents) ? parents.map(parentOf) : [parentOf(parents)],
      refs: refs[row] ?? [],
    };
    if (uncommitted[row]) commit.uncommitted = uncommitted[row];
    return commit;
  });
  for (const row of columns.unreachable) commits[row].unreachable = true;
  return commits;
}
