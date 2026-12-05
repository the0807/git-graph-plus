// Flat (list view) representation of changed files for the commit details
// panel: file name plus its parent directory, matching VS Code's Changes
// panel list view (issue #60). Sort keys mirror `scm.defaultViewSortKey`.
export interface FlatFileEntry {
  path: string;
  name: string;
  dir: string;
  status?: string;
}

export type FileSortKey = 'path' | 'name' | 'status';

// Added first, then edits, then removals; unknown statuses go last.
const STATUS_ORDER = ['A', 'M', 'R', 'C', 'D', 'N'];

function statusRank(status?: string): number {
  const i = status ? STATUS_ORDER.indexOf(status) : -1;
  return i === -1 ? STATUS_ORDER.length : i;
}

export function toFlatFileList(
  files: ReadonlyArray<{ path: string; status?: string }>,
  sortKey: FileSortKey = 'path',
): FlatFileEntry[] {
  const byPath = (a: FlatFileEntry, b: FlatFileEntry) => a.path.localeCompare(b.path);
  const compare: (a: FlatFileEntry, b: FlatFileEntry) => number =
    sortKey === 'name' ? (a, b) => a.name.localeCompare(b.name) || byPath(a, b)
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

/** Folder path of each tree level above a row: "src/lib/a.ts" -> ["src", "src/lib"]. */
export function ancestorDirs(path: string): string[] {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}
