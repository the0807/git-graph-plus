// Flat (list view) representation of changed files for the commit details
// panel: file name plus its parent directory, matching VS Code's Changes
// panel list view (issue #60). Sort keys mirror `scm.defaultViewSortKey`.
import type { FileStatus } from '../../../../src/git/file-status';
import type { FileSortKey } from '../types';

export interface FlatFileEntry {
  path: string;
  name: string;
  dir: string;
  status?: FileStatus;
}

export type { FileSortKey };

// Added first, then edits, then removals, and what is neither last.
const STATUS_RANK: Readonly<Record<FileStatus, number>> = { A: 0, M: 1, R: 2, C: 3, D: 4, N: 5, T: 6, U: 6 };

const statusRank = (status?: FileStatus): number => (status ? STATUS_RANK[status] : 6);

// One collator for every comparison: localeCompare builds its own each call,
// which a sort of tens of thousands of paths repeats millions of times.
const collator = new Intl.Collator();

export function toFlatFileList(
  files: ReadonlyArray<{ path: string; status?: FileStatus }>,
  sortKey: FileSortKey = 'path',
): FlatFileEntry[] {
  const byPath = (a: FlatFileEntry, b: FlatFileEntry) => collator.compare(a.path, b.path);
  const compare: (a: FlatFileEntry, b: FlatFileEntry) => number =
    sortKey === 'name' ? (a, b) => collator.compare(a.name, b.name) || byPath(a, b)
    : sortKey === 'status' ? (a, b) => statusRank(a.status) - statusRank(b.status) || byPath(a, b)
    : byPath;
  return files
    .map(({ path, status }) => {
      const slash = path.lastIndexOf('/');
      return {
        path,
        name: path.slice(slash + 1),
        dir: slash >= 0 ? path.slice(0, slash) : '',
        status,
      };
    })
    .sort(compare);
}

