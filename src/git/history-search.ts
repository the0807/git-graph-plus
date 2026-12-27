import { isHashLike } from './commit-hash';
import type { GitHost } from './git-host';
import { HISTORY_REFS } from './git-log';
import { shortRefName } from './ref-names';
import type { HistoryMatches } from './types';

/** How many commits a search or a file's history gives at most: enough to look through by hand. */
export const LISTING_LIMIT = 1000;

type SearchHost = Pick<GitHost, 'exec'>;

/** `<hash> <unix time>` lines as commit times by hash. */
function commitTimes(raw: string): Array<[string, number]> {
  return raw.split('\n').filter(Boolean).map(line => {
    const [hash, time] = line.split(' ');
    return [hash, Number(time)];
  });
}

/**
 * Searches every branch, remote branch and tag, also what the graph hasn't
 * loaded: commit messages, authors, hashes and ref names. Case doesn't matter,
 * and the text is taken as it is, not as a pattern.
 */
export class HistorySearch {
  constructor(private readonly git: SearchHost) {}

  async search(query: string, limit = LISTING_LIMIT): Promise<HistoryMatches> {
    // git reads each line as a pattern of its own.
    const text = query.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    if (!text) return { hashes: [], truncated: false };
    // One more than shown tells whether there are more.
    const log = (...args: string[]) => ['log', '--format=%H %ct', `--max-count=${limit + 1}`, ...args];
    // git combines --grep and --author with "and", hence a run for each.
    const found = await Promise.all([
      this.git.exec(log('-i', '--fixed-strings', `--grep=${text}`, ...HISTORY_REFS, '--')).then(commitTimes),
      this.git.exec(log('-i', '--fixed-strings', `--author=${text}`, ...HISTORY_REFS, '--')).then(commitTimes),
      this.byHash(text, '%H %ct').then(commitTimes),
      this.byRefName(text),
    ]);
    const times = new Map(found.flat());
    const hashes = [...times].sort((a, b) => b[1] - a[1]).map(([hash]) => hash);
    return { hashes: hashes.slice(0, limit), truncated: hashes.length > limit };
  }

  /** The commits with the text in their subject or as the start of their hash,
   *  the latest first. */
  async subjects(query: string, limit = LISTING_LIMIT): Promise<Array<{ hash: string; subject: string }>> {
    const text = query.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    if (!text) return [];
    const format = '%H%x00%s';
    const [byHash, bySubject] = await Promise.all([
      this.byHash(text, format),
      this.git.exec(['log', `--format=${format}`, `--max-count=${limit}`, '-i', '--fixed-strings', `--grep=${text}`, ...HISTORY_REFS, '--']),
    ]);
    const parse = (raw: string) => raw.split('\n').filter(Boolean).map(line => {
      const [hash, subject = ''] = line.split('\0');
      return { hash, subject };
    });
    const wanted = text.toLowerCase();
    // --grep looks in the whole message.
    const found = [...parse(byHash), ...parse(bySubject).filter(({ subject }) => subject.toLowerCase().includes(wanted))];
    return [...new Map(found.map(commit => [commit.hash, commit])).values()];
  }

  private async byHash(text: string, format: string): Promise<string> {
    if (!isHashLike(text, 4)) return '';
    // No such commit, or several: an ordinary word can look like a hash.
    return this.git.exec(['log', '-1', `--format=${format}`, text, '--']).catch(() => '');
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
