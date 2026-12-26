import { isHashLike } from './commit-hash';
import { GitTimeoutError } from './git-error';
import type { GitHost } from './git-host';
import { HISTORY_REFS } from './git-log';
import { shortRefName } from './ref-names';
import type { HistoryMatches } from './types';

/** How many commits a search or a file's history gives at most: enough to look through by hand. */
export const LISTING_LIMIT = 1000;

/** Comparing the trees of every commit can take minutes in a huge repository.
 *  Past this the search shows what it has without the file paths. */
const PATH_SEARCH_TIMEOUT_MS = 10_000;

type SearchHost = Pick<GitHost, 'exec'>;

/** A pathspec for every path that contains `text`, in any case. */
export function pathContaining(text: string): string {
  return `:(icase)*${text.replace(/[\\*?[\]]/g, '\\$&')}*`;
}

/** `<hash> <unix time>` lines as commit times by hash. */
function commitTimes(raw: string): Array<[string, number]> {
  return raw.split('\n').filter(Boolean).map(line => {
    const [hash, time] = line.split(' ');
    return [hash, Number(time)];
  });
}

/**
 * Searches every branch, remote branch and tag, also what the graph hasn't
 * loaded: commit messages, authors, hashes, ref names and the paths of changed
 * files. Case doesn't matter, and the text is taken as it is, not as a pattern.
 */
export class HistorySearch {
  constructor(private readonly git: SearchHost) {}

  async search(query: string, limit = LISTING_LIMIT): Promise<HistoryMatches> {
    // git reads each line as a pattern of its own.
    const text = query.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    if (!text) return { hashes: [], truncated: false, pathsSkipped: false };
    // One more than shown tells whether there are more.
    const log = (...args: string[]) => ['log', '--format=%H %ct', `--max-count=${limit + 1}`, ...args];
    let pathsSkipped = false;
    // git combines --grep and --author with "and", hence a run for each.
    const found = await Promise.all([
      this.git.exec(log('-i', '--fixed-strings', `--grep=${text}`, ...HISTORY_REFS, '--')).then(commitTimes),
      this.git.exec(log('-i', '--fixed-strings', `--author=${text}`, ...HISTORY_REFS, '--')).then(commitTimes),
      // The full history: by default git leaves out the side of a merge that
      // the merge undid.
      this.git.exec(log('--full-history', ...HISTORY_REFS, '--', pathContaining(text)), { timeout: PATH_SEARCH_TIMEOUT_MS }).then(commitTimes)
        .catch((err: unknown) => {
          if (!(err instanceof GitTimeoutError)) throw err;
          pathsSkipped = true;
          return [];
        }),
      this.byHash(text),
      this.byRefName(text),
    ]);
    const times = new Map(found.flat());
    const hashes = [...times].sort((a, b) => b[1] - a[1]).map(([hash]) => hash);
    return { hashes: hashes.slice(0, limit), truncated: hashes.length > limit, pathsSkipped };
  }

  private async byHash(text: string): Promise<Array<[string, number]>> {
    if (!isHashLike(text, 4)) return [];
    // No such commit, or several: an ordinary word can look like a hash.
    return this.git.exec(['log', '-1', '--format=%H %ct', text, '--']).then(commitTimes).catch(() => []);
  }

  private async byRefName(text: string): Promise<Array<[string, number]>> {
    const raw = await this.git.exec([
      'for-each-ref',
      // An annotated tag's own fields are the tag's; `*` gives the commit's.
      '--format=%(refname)%00%(objectname) %(committerdate:unix)%00%(*objectname) %(*committerdate:unix)',
      'refs/heads', 'refs/remotes', 'refs/tags',
    ]);
    const wanted = text.toLowerCase();
    return raw.split('\n').flatMap(line => {
      const [ref, own, tagged] = line.split('\0');
      if (!ref || !shortRefName(ref).toLowerCase().includes(wanted)) return [];
      // Neither has a date when the tag is on a file or a folder.
      return commitTimes([own, tagged].find(target => /^\w+ \d+$/.test(target)) ?? '');
    });
  }
}
