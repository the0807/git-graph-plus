import type { FileStatus } from './file-status';
import type { ChangeCounts, ChangedFile } from './types';

/** Counts what `uncommittedFiles()` lists. `total` and the kinds take each file
 *  once, though one with both staged and other changes is listed twice. What
 *  is neither new nor gone counts as modified: also a renamed file and one
 *  with a conflict. */
export function changeCounts(files: readonly ChangedFile[]): ChangeCounts {
  const statuses = new Map<string, { staged?: FileStatus; unstaged?: FileStatus }>();
  let staged = 0;
  for (const file of files) {
    const known = statuses.get(file.path) ?? {};
    if (file.staged) staged++;
    known[file.staged ? 'staged' : 'unstaged'] = file.status;
    statuses.set(file.path, known);
  }
  const counts: ChangeCounts = { staged, unstaged: files.length - staged, total: statuses.size, modified: 0, added: 0, deleted: 0 };
  for (const status of statuses.values()) counts[kindOf(status)]++;
  return counts;
}

function kindOf({ staged, unstaged }: { staged?: FileStatus; unstaged?: FileStatus }): 'modified' | 'added' | 'deleted' {
  if (staged === 'U' || unstaged === 'U') return 'modified';
  if (unstaged === 'D') return 'deleted';
  // Taken out of the index, and there again.
  if (staged === 'D') return unstaged ? 'modified' : 'deleted';
  // 'N' is a repository inside this one.
  return [staged, unstaged].some(status => status === 'A' || status === 'N') ? 'added' : 'modified';
}
