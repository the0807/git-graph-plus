import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GitService } from '../../git-service';
import { TempRepo, commit, createTempRepo, head, runGit } from './helpers';

describe('GitService integration — bisect', () => {
  let repo: TempRepo;
  let svc: GitService;
  // A linear history where commit #3 is the "first bad". Each test rebuilds
  // it; bisect mutates HEAD heavily so we want strict isolation.
  let goodSha: string;
  let badSha: string;
  let culpritSha: string;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);

    // Build: g0 (good) → g1 → bad-introduced → g3 → g4 (bad)
    goodSha = commit(repo.path, 'g0', { 'f.txt': 'ok\n' });
    commit(repo.path, 'g1', { 'f.txt': 'ok\nline1\n' });
    culpritSha = commit(repo.path, 'introduce bug', { 'f.txt': 'BUG\nline1\n' });
    commit(repo.path, 'g3', { 'f.txt': 'BUG\nline1\nline2\n' });
    badSha = commit(repo.path, 'g4', { 'f.txt': 'BUG\nline1\nline2\nline3\n' });
  });
  afterEach(() => repo.cleanup());

  it('start + good + bad walks to the first-bad commit and the bisect log records it', async () => {
    await svc.bisectStart(badSha, goodSha);
    // After start with bad+good, git checks out the midpoint; we mark it good
    // because the bug isn't there yet (commits 'g1' = midpoint of 5).
    // To keep this deterministic regardless of git's midpoint pick, walk by
    // querying HEAD's subject and answering accordingly.
    for (let i = 0; i < 10; i++) {
      const subject = runGit(repo.path, ['log', '-1', '--format=%s']).trim();
      const hash = head(repo.path);
      if (hash === culpritSha || subject === 'introduce bug' || subject.startsWith('g3') || subject.startsWith('g4')) {
        // This commit (or anything after it) is bad.
        await svc.bisectBad();
      } else {
        await svc.bisectGood();
      }
      if ((await svc.bisectStatus())?.phase === 'found') break;
    }

    expect(await svc.bisectStatus()).toEqual({ phase: 'found', culprit: culpritSha, subject: 'introduce bug' });

    await svc.bisectReset();
  });

  it('marks only the given commit when it is sent twice, as by a double click', async () => {
    await svc.bisectStart(badSha, goodSha);
    const tested = head(repo.path);
    await svc.bisectSkip(tested);
    await svc.bisectSkip(tested);
    const skipped = runGit(repo.path, ['for-each-ref', '--format=%(objectname)', 'refs/bisect/skip-*']).trim();
    expect(skipped).toBe(tested);
  });

  it('refuses a good value that is no commit instead of taking it as a path', async () => {
    await expect(svc.bisectStart(badSha, 'UNCOMMITTED')).rejects.toThrow('UNCOMMITTED');
    expect(await svc.bisectStatus()).toBeNull();
  });

  it('bisectReset returns HEAD to the pre-bisect ref', async () => {
    const beforeHead = head(repo.path);
    await svc.bisectStart(badSha, goodSha);
    // Even mid-bisect, reset should restore.
    await svc.bisectReset();
    expect(head(repo.path)).toBe(beforeHead);
  });

  it('bisectSkip advances past the currently-checked-out commit', async () => {
    await svc.bisectStart(badSha, goodSha);
    const midHead = head(repo.path);
    await svc.bisectSkip();
    // After skip, HEAD should be on a different commit (git picked another
    // midpoint to test). The exact commit depends on git's internal walk.
    expect(head(repo.path)).not.toBe(midHead);
    await svc.bisectReset();
  });

  // bisectStatus reads the repo itself, so a bisect started or finished in a
  // terminal (not through these methods) still drives the banner.
  describe('bisectStatus', () => {
    it('is null when no bisect is in progress', async () => {
      expect(await svc.bisectStatus()).toBeNull();
    });

    it('reports remaining steps and the commit under test for a bisect started outside the extension', async () => {
      runGit(repo.path, ['bisect', 'start', badSha, goodSha]);
      const status = await svc.bisectStatus();
      expect(status).toMatchObject({ phase: 'testing', current: head(repo.path) });
      if (status?.phase !== 'testing') throw new Error('not testing');
      expect(status.steps).toBeGreaterThanOrEqual(0);
      runGit(repo.path, ['bisect', 'reset']);
    });

    it('reports the first bad commit once git found it', async () => {
      runGit(repo.path, ['bisect', 'start', badSha, goodSha]);
      for (let i = 0; i < 10; i++) {
        const subject = runGit(repo.path, ['log', '-1', '--format=%s']).trim();
        const bad = subject === 'introduce bug' || subject === 'g3' || subject === 'g4';
        const out = runGit(repo.path, ['bisect', bad ? 'bad' : 'good']);
        if (/is the first (?:bad|'bad') commit/.test(out)) break; // 2.56+ quotes the term
      }
      expect(await svc.bisectStatus()).toEqual({ phase: 'found', culprit: culpritSha, subject: 'introduce bug' });
      runGit(repo.path, ['bisect', 'reset']);
    });

    it('is waiting when only one side is marked yet', async () => {
      runGit(repo.path, ['bisect', 'start']);
      runGit(repo.path, ['bisect', 'bad', badSha]);
      expect(await svc.bisectStatus()).toEqual({ phase: 'waiting' });
      runGit(repo.path, ['bisect', 'reset']);
    });

    // `--term-old/--term-new` names the refs after the terms, and git
    // refuses `bisect good`/`bad` in such a bisect.
    it('follows a bisect started with custom terms', async () => {
      runGit(repo.path, ['bisect', 'start', '--term-old=old', '--term-new=new', badSha, goodSha]);
      expect((await svc.bisectStatus())?.phase).toBe('testing');
      const before = head(repo.path);
      await svc.bisectGood();
      expect(runGit(repo.path, ['for-each-ref', '--format=%(refname)', `refs/bisect/old-${before}`]).trim())
        .toBe(`refs/bisect/old-${before}`);
      runGit(repo.path, ['bisect', 'reset']);
    });

    it('is null again after the bisect is reset', async () => {
      runGit(repo.path, ['bisect', 'start', badSha, goodSha]);
      runGit(repo.path, ['bisect', 'reset']);
      expect(await svc.bisectStatus()).toBeNull();
    });
  });

  it('rejects refs starting with -', async () => {
    await expect(svc.bisectStart('-bad')).rejects.toThrow("must not start with '-'");
    await expect(svc.bisectGood('-good')).rejects.toThrow("must not start with '-'");
    await expect(svc.bisectBad('-bad')).rejects.toThrow("must not start with '-'");
  });
});
