import type { GitHost } from './git-host';
import { LISTING_LIMIT } from './history-search';
import { literalPaths } from './pathspec';

type FileHistoryHost = Pick<GitHost, 'exec' | 'assertSafeRef' | 'assertSafePath'>;

/** The commits that changed a file, newest first. */
export interface FileCommits {
  hashes: string[];
  /** The file's path in each commit: a rename changes it. */
  paths: Record<string, string>;
  truncated: boolean;
}

// Tells a commit's hash from a path, which could be 40 hex digits too.
const COMMIT_MARK = '\x01';

/** Reads `git log -z --name-only --format=%x01%H`: each commit's mark and hash,
 *  then the paths it changed, none for a merge. */
export function parseFileCommits(raw: string, path: string): Pick<FileCommits, 'hashes' | 'paths'> {
  const hashes: string[] = [];
  const paths: Record<string, string> = {};
  let current = path;
  for (const field of raw.split('\0')) {
    const text = field.replace(/^\n/, '');
    if (text.startsWith(COMMIT_MARK)) {
      hashes.push(text.slice(COMMIT_MARK.length));
      // Until its own path follows: the one it has in the next newer commit.
      paths[hashes[hashes.length - 1]] = current;
    } else if (text && hashes.length > 0) {
      current = text;
      paths[hashes[hashes.length - 1]] = current;
    }
  }
  return { hashes, paths };
}

/** The history of one file, across renames. */
export class FileHistory {
  constructor(private readonly git: FileHistoryHost) {}

  /** @param from A commit that has the file under this name; the current
   *    branch may have renamed it since, or not have it at all. */
  async read(path: string, from?: string, limit = LISTING_LIMIT): Promise<FileCommits> {
    this.git.assertSafePath(path, 'file history');
    if (from !== undefined) this.git.assertSafeRef(from, 'file history');
    const raw = await this.git.exec([
      'log', '--follow', '--name-only', '-z', `--format=%x01%H`, `--max-count=${limit + 1}`,
      // HEAD names no commit in a new repository.
      '--ignore-missing', 'HEAD', ...(from ? [from] : []),
      '--', ...literalPaths([path]),
    ]);
    const { hashes, paths } = parseFileCommits(raw, path);
    const truncated = hashes.length > limit;
    if (truncated) delete paths[hashes[limit]];
    return { hashes: hashes.slice(0, limit), paths, truncated };
  }
}
