type Row = { readonly hash: string };

/** The row of each commit in a list, by hash. */
export function rowsByHash(commits: readonly Row[]): ReadonlyMap<string, number> {
  const rows = new Map<string, number>();
  for (let row = 0; row < commits.length; row++) rows.set(commits[row].hash, row);
  return rows;
}

/** `rowsByHash()` that gives the same map again for a list with the same hashes:
 *  a new count of uncommitted changes replaces the list, but moves no row. */
export function createRowIndex(): (commits: readonly Row[]) => ReadonlyMap<string, number> {
  let known: { commits: readonly Row[]; rows: ReadonlyMap<string, number> } | null = null;
  return commits => {
    const same = known?.commits.length === commits.length && known.commits.every((commit, row) => commit.hash === commits[row].hash);
    known = { commits, rows: known && same ? known.rows : rowsByHash(commits) };
    return known.rows;
  };
}
