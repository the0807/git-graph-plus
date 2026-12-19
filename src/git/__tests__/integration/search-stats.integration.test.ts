import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFileSync } from 'fs';
import { join } from 'path';
import type { StatsPeriod } from '../../git-stats';
import { GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, runGit } from './helpers';

describe('GitService integration — search & stats', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  it('stats leave out the internal commits of a stash and notes', async () => {
    commit(repo.path, 'base', { 'a.txt': '1\n' });
    writeFileSync(join(repo.path, 'a.txt'), '2\n');
    runGit(repo.path, ['stash', 'push', '-m', 'parked']);
    runGit(repo.path, ['notes', 'add', '-m', 'a note', 'HEAD']);

    const stats = await svc.stats();
    expect(stats.byAuthor.reduce((n, a) => n + a.count, 0)).toBe(1);
  });

  it('stats count only the commits of the period', async () => {
    const DAY = 24 * 60 * 60;
    const now = Math.floor(Date.now() / 1000);
    // fast-import, to date the commits without touching the environment.
    const at = (author: string, daysAgo: number) =>
      `commit refs/heads/main\ncommitter ${author} <${author}@x.com> ${now - daysAgo * DAY} +0000\ndata 1\nx\n`;
    runGit(repo.path, ['fast-import', '--quiet'], at('old', 800) + at('thisyear', 100) + at('recent', 2));

    const authors = async (period: StatsPeriod) => (await svc.stats(period)).byAuthor.map(a => a.author);
    expect(await authors('all')).toEqual(['old', 'recent', 'thisyear']);
    expect(await authors('year')).toEqual(['recent', 'thisyear']);
    expect(await authors('month')).toEqual(['recent']);
  });

  describe('searchByHash', () => {
    it('returns the matching commit', async () => {
      commit(repo.path, 'first');
      const target = commit(repo.path, 'find me');

      const found = await svc.searchByHash(target);
      expect(found).not.toBeNull();
      expect(found?.hash).toBe(target);
      expect(found?.subject).toBe('find me');
    });

    it('returns null for an unknown hash', async () => {
      commit(repo.path, 'init');
      const found = await svc.searchByHash('deadbeefdeadbeefdeadbeefdeadbeefdeadbeef');
      expect(found).toBeNull();
    });
  });

  describe('stats: by author', () => {
    it('aggregates commit counts by author', async () => {
      runGit(repo.path, ['commit', '--allow-empty', '-m', '1', '--author=Alice <a@x.com>']);
      runGit(repo.path, ['commit', '--allow-empty', '-m', '2', '--author=Alice <a@x.com>']);
      runGit(repo.path, ['commit', '--allow-empty', '-m', '3', '--author=Bob <b@x.com>']);

      const stats = (await svc.stats()).byAuthor;
      const alice = stats.find(s => s.author === 'Alice');
      const bob = stats.find(s => s.author === 'Bob');
      expect(alice?.count).toBe(2);
      expect(bob?.count).toBe(1);
      expect(alice?.email).toBe('a@x.com');
    });

    it('orders authors by commit count, then a tie by name and email, whatever the log order', async () => {
      runGit(repo.path, ['commit', '--allow-empty', '-m', '1', '--author=Zed <z@x.com>']);
      runGit(repo.path, ['commit', '--allow-empty', '-m', '2', '--author=Charlie <c2@x.com>']);
      runGit(repo.path, ['commit', '--allow-empty', '-m', '3', '--author=Charlie <c1@x.com>']);
      runGit(repo.path, ['commit', '--allow-empty', '-m', '4', '--author=Amy <a@x.com>']);
      runGit(repo.path, ['commit', '--allow-empty', '-m', '5', '--author=Zed <z@x.com>']);

      const stats = (await svc.stats()).byAuthor;
      expect(stats.map(s => `${s.author} ${s.email} ${s.count}`)).toEqual([
        'Zed z@x.com 2',
        'Amy a@x.com 1',
        'Charlie c1@x.com 1',
        'Charlie c2@x.com 1',
      ]);
    });
  });

  describe('stats: by weekday and hour', () => {
    it('returns weekday/hour buckets with counts', async () => {
      commit(repo.path, 'one');
      commit(repo.path, 'two');
      commit(repo.path, 'three');

      const buckets = (await svc.stats()).byWeekdayHour;
      // Three commits, all at the same fixed time from NOISY_ENV_OVERRIDES,
      // should land in a single bucket with count 3.
      expect(buckets.length).toBe(1);
      expect(buckets[0].count).toBe(3);
      expect(buckets[0].weekday).toBeGreaterThanOrEqual(0);
      expect(buckets[0].weekday).toBeLessThanOrEqual(6);
      expect(buckets[0].hour).toBeGreaterThanOrEqual(0);
      expect(buckets[0].hour).toBeLessThanOrEqual(23);
    });
  });
});
