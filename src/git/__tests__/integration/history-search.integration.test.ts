import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GitError, GitTimeoutError } from '../../git-error';
import { GitService } from '../../git-service';
import { HistorySearch, pathContaining } from '../../history-search';
import { TempRepo, commit, createTempRepo, runGit } from './helpers';

describe('searching all history', () => {
  let repo: TempRepo;
  let svc: GitService;
  const names: Record<string, string> = {};
  const add = (name: string, message: string, files: Record<string, string>) => { names[commit(repo.path, message, files)] = name; };
  const found = async (query: string) => (await svc.searchHistory(query)).hashes.map(h => names[h]).sort();

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    add('first', 'Fix LOGIN\n\nbody has 100% [x]', { 'src/Auth/token.ts': '1\n' });
    add('second', 'second', { 'src/a[1].ts': '1\n' });
    runGit(repo.path, ['checkout', '-q', '-b', 'topic/search']);
    add('topic', '로그인 수정', { 'other.txt': '1\n' });
    runGit(repo.path, ['checkout', '-q', 'main']);
    add('last', 'last', { 'z.txt': '1\n' });
  });
  afterEach(() => repo.cleanup());

  it('finds messages, authors, paths, hashes and refs on every branch, in any case and as plain text', async () => {
    runGit(repo.path, ['tag', '-a', 'v1.0', '-m', 'x', 'HEAD~1']);
    const topic = Object.keys(names).find(h => names[h] === 'topic')!;
    const queries: Array<[string, string[]]> = [
      ['login', ['first']],
      ['% [X]', ['first']],
      ['로그인', ['topic']],
      ['AUTHOR@example', ['first', 'last', 'second', 'topic']],
      ['src/auth', ['first']],
      ['TOKEN', ['first']],
      ['a[1]', ['second']],
      ['a*1', []],
      [topic.slice(0, 8), ['topic']],
      ['topic/', ['topic']],
      ['V1.0', ['second']],
      ['--all', []],
      ['  ', []],
      // One text, not a pattern per line (a pasted query).
      ['nothing\nlogin', []],
    ];
    for (const [query, expected] of queries) expect(await found(query), query).toEqual(expected);
  });

  it('says when there are more than it lists', async () => {
    const { hashes, truncated } = await svc.searchHistory('author@example', 2);
    expect([hashes.length, truncated]).toEqual([2, true]);
    expect((await svc.searchHistory('author@example', 4)).truncated).toBe(false);
  });

  it('lists nothing in a repository without commits', async () => {
    const empty = createTempRepo();
    try {
      expect((await new GitService(empty.path).searchHistory('x')).hashes).toEqual([]);
    } finally {
      empty.cleanup();
    }
  });

  it('leaves the file paths out when they take too long, but not on another failure', async () => {
    const search = (err: Error) => new HistorySearch({
      exec: async args => {
        if (args.at(-1) === pathContaining('x')) throw err;
        return args.includes('--grep=x') ? 'abc 5\n' : '';
      },
    }).search('x');
    expect(await search(new GitTimeoutError([], 1))).toEqual({ hashes: ['abc'], truncated: false, pathsSkipped: true });
    await expect(search(new GitError('bad', 1, []))).rejects.toThrow('bad');
  });

  it('reads the listed commits in order and tells which are on HEAD', async () => {
    const [first, second, topic, last] = Object.keys(names);
    const { commits, onHead } = await svc.listCommits([topic, first, last, second]);
    expect(commits.map(c => names[c.hash])).toEqual(['topic', 'first', 'last', 'second']);
    expect(commits[0].refs.map(r => r.name)).toEqual(['topic/search']);
    expect(onHead).toEqual([first, last, second]);
    expect(await svc.listCommits([])).toEqual({ commits: [], onHead: [] });
  });
});
