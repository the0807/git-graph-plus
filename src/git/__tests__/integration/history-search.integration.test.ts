import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GitService } from '../../git-service';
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

  it('finds messages, authors, hashes and refs on every branch, in any case and as plain text', async () => {
    runGit(repo.path, ['tag', '-a', 'v1.0', '-m', 'x', 'HEAD~1']);
    const topic = Object.keys(names).find(h => names[h] === 'topic')!;
    const queries: Array<[string, string[]]> = [
      ['login', ['first']],
      ['% [X]', ['first']],
      ['로그인', ['topic']],
      ['AUTHOR@example', ['first', 'last', 'second', 'topic']],
      // The files a commit changed aren't searched.
      ['src/auth', []],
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

  it('gives the subjects a text is in, and the commit a hash is of', async () => {
    const subjects = async (query: string) => (await svc.searchSubjects(query)).map(c => c.subject);
    const topic = Object.keys(names).find(h => names[h] === 'topic')!;
    expect(await subjects('login')).toEqual(['Fix LOGIN']);
    // Only in the body.
    expect(await subjects('100%')).toEqual([]);
    expect(await svc.searchSubjects(topic.slice(0, 8))).toEqual([{ hash: topic, subject: '로그인 수정' }]);
    expect(await subjects('--all')).toEqual([]);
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
});
