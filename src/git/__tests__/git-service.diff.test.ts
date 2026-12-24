import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GitService, GitError } from '../git-service';
import { mockExec } from './git-service.helpers';
import * as gitBinary from '../git-binary';

// Every push flag that depends on git's version sees a recent git, whatever
// is installed here; a test that needs another version overrides it once.
beforeEach(() => { vi.spyOn(gitBinary, 'getGitVersion').mockResolvedValue([2, 50, 0]); });
afterEach(() => { vi.restoreAllMocks(); });

describe('GitService', () => {
  let service: GitService;

  beforeEach(() => {
    service = new GitService('/tmp/test-repo');
  });

  describe('showCommitFiles merge commit', () => {
    it('diffs a merge commit against its first parent only (#98)', async () => {
      const svc = new GitService('/tmp/test-repo');
      const nameStatusRanges: string[] = [];
      mockExec(svc, async (args: string[]) => {
        // commitParents: git log -1 --format=%P <hash>
        if (args[0] === 'log' && args.includes('--format=%P')) return 'parentA parentB\n';
        if (args[0] === 'diff' && args.includes('--name-status')) {
          const range = args[args.length - 1];
          nameStatusRanges.push(range);
          if (range === 'merge^..merge') return 'A\0from-pr.txt\0';
          return 'A\0from-target-branch.txt\0';
        }
        return '';
      });
      const files = await svc.showCommitFiles('merge');
      expect(files).toEqual([{ path: 'from-pr.txt', status: 'A' }]);
      expect(nameStatusRanges).toEqual(['merge^..merge']);
    });
  });

  describe('getEmptyTreeRef', () => {
    it('reads the object format once per repo, and again after a failure', async () => {
      const svc = new GitService('/tmp/test-repo');
      let reads = 0;
      mockExec(svc, async (args: string[]) => {
        if (args.includes('--show-object-format')) {
          reads++;
          if (reads === 1) throw new GitError('busy', 128, args);
          return 'sha256\n';
        }
        return '';
      });
      await expect(svc.getEmptyTreeRef()).rejects.toThrow('busy');
      expect(await svc.getEmptyTreeRef()).toBe('6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321');
      await svc.getEmptyTreeRef();
      expect(reads).toBe(2);
    });
  });

  describe('commit click latency', () => {
    // Each git call resolves a tick later; `peak` is how many ran at once.
    function track(svc: GitService, answer: (args: string[]) => string | Error) {
      const seen: string[][] = [];
      let inFlight = 0;
      let peak = 0;
      mockExec(svc, async (args: string[]) => {
        seen.push(args);
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise(r => setTimeout(r, 5));
        inFlight--;
        const out = answer(args);
        if (out instanceof Error) throw out;
        return out;
      });
      return { seen, peak: () => peak };
    }

    it('reads the parents and the file list at once', async () => {
      const svc = new GitService('/tmp/test-repo');
      const t = track(svc, args => {
        if (args.includes('--format=%P')) return 'p\n';
        if (args[0] === 'diff') return 'M\0a.txt\0';
        return '';
      });
      expect(await svc.showCommitFiles('c1')).toEqual([{ path: 'a.txt', status: 'M' }]);
      expect(t.peak()).toBe(2);
    });

    // A stash has two or three parents, so only such a commit can be one.
    it('lists the stashes only for a commit with several parents', async () => {
      const single = new GitService('/tmp/test-repo');
      const one = track(single, args => (args.includes('--format=%P') ? 'p\n' : ''));
      await single.showCommitFiles('c1');
      expect(one.seen.some(a => a[0] === 'stash')).toBe(false);

      const merge = new GitService('/tmp/test-repo');
      const two = track(merge, args => (args.includes('--format=%P') ? 'p1 p2\n' : ''));
      await merge.showCommitFiles('m1');
      expect(two.seen.some(a => a[0] === 'stash')).toBe(true);
    });

    it('a root commit, whose early first-parent diff fails, still lists its files', async () => {
      const svc = new GitService('/tmp/test-repo');
      const t = track(svc, args => {
        if (args.includes('--format=%P')) return '\n';
        if (args[0] === 'diff') return new GitError("bad revision 'root^'", 128, args);
        if (args[0] === 'diff-tree') return 'A\0first.txt\0';
        return '';
      });
      expect(await svc.showCommitFiles('root')).toEqual([{ path: 'first.txt', status: 'A' }]);
      expect(t.seen.some(a => a[0] === 'diff-tree')).toBe(true);
    });

    it('re-runs the diff to surface a real failure on a normal commit', async () => {
      const svc = new GitService('/tmp/test-repo');
      track(svc, args => {
        if (args.includes('--format=%P')) return 'p\n';
        if (args[0] === 'diff') return new GitError('fatal: out of memory', 128, args);
        return '';
      });
      await expect(svc.showCommitDiff('c1', 'a.txt')).rejects.toThrow('out of memory');
    });

    it('reads a file diff alongside the parents', async () => {
      const svc = new GitService('/tmp/test-repo');
      const t = track(svc, args => {
        if (args.includes('--format=%P')) return 'p\n';
        if (args[0] === 'diff') return 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-x\n+y\n';
        return '';
      });
      const [diff] = await svc.showCommitDiff('c1', 'a.txt');
      expect(diff.file).toBe('a.txt');
      expect(t.peak()).toBeGreaterThanOrEqual(2);
    });

    it("reads a file's diffs in several selected commits a few at a time when the batch log fails", async () => {
      const svc = new GitService('/tmp/test-repo');
      let diffsRunning = 0;
      let diffPeak = 0;
      mockExec(svc, async (args: string[]) => {
        if (args[0] === 'log' && args.includes('--stdin')) throw new Error('old git');
        const isDiff = args.includes('--no-color');
        if (isDiff) { diffsRunning++; diffPeak = Math.max(diffPeak, diffsRunning); }
        await new Promise(r => setTimeout(r, 5));
        if (isDiff) diffsRunning--;
        if (args.includes('--format=%P')) return 'p\n';
        if (isDiff) return 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-x\n+y\n';
        return '';
      });
      const res = await svc.multiCommitFileSections('a.txt', [{ commit: 'c3' }, { commit: 'c2' }, { commit: 'c1' }]);
      expect(res.map(s => s.commit)).toEqual(['c3', 'c2', 'c1']);
      expect(diffPeak).toBe(3);
    });

    it('reads the files of a large selection a few commits at a time when the batch lists none', async () => {
      const svc = new GitService('/tmp/test-repo');
      let running = 0;
      let peak = 0;
      mockExec(svc, async (args: string[]) => {
        const isList = args.includes('--name-status');
        if (isList) { running++; peak = Math.max(peak, running); }
        await new Promise(r => setTimeout(r, 5));
        if (isList) running--;
        if (args.includes('--format=%P')) return 'p\n';
        if (isList) return 'M\0a.txt\0';
        return '';
      });
      const hashes = Array.from({ length: 12 }, (_, i) => `c${i}`);
      const files = await svc.multiCommitFiles(hashes);
      expect(files[0].commits.map(c => c.commit)).toEqual(hashes);
      expect(peak).toBe(3);
    });
  });

  describe('getUncommittedDiff', () => {
    it('returns staged and unstaged file lists', async () => {
      // porcelain format: XY PATH (X=staged, Y=unstaged)
      mockExec(service, async () => 'M  src/foo.ts\0A  src/bar.ts\0 M src/old.ts\0?? src/new.ts\0');

      const result = await service.getUncommittedDiff();
      expect(result.staged).toEqual([
        { path: 'src/foo.ts', status: 'M' },
        { path: 'src/bar.ts', status: 'A' },
      ]);
      expect(result.unstaged).toEqual([
        { path: 'src/old.ts', status: 'M' },
        { path: 'src/new.ts', status: 'U' },
      ]);
    });

    it('returns empty arrays when no changes', async () => {
      mockExec(service, async () => '');
      const result = await service.getUncommittedDiff();
      expect(result.staged).toEqual([]);
      expect(result.unstaged).toEqual([]);
    });

    it('marks untracked entries with trailing slash as nested repos', async () => {
      // Nested git repos (not registered as submodules) surface as untracked
      // directories with a trailing slash. They should be flagged with status
      // 'N' so the UI can show a meaningful hint instead of an empty diff.
      mockExec(service, async () => '?? nested-repo/\0?? submodule-test/\0?? src/new.ts\0');

      const result = await service.getUncommittedDiff();
      expect(result.unstaged).toEqual([
        { path: 'nested-repo', status: 'N' },
        { path: 'submodule-test', status: 'N' },
        { path: 'src/new.ts', status: 'U' },
      ]);
    });

    it('preserves leading space when first line is unstaged-only', async () => {
      // Regression: trimming the whole output dropped the first line's leading
      // space, shifting columns so the file landed in `staged` with its first
      // character chopped off.
      mockExec(service, async () => ' M src/foo.ts\0 M src/bar.ts\0');

      const result = await service.getUncommittedDiff();
      expect(result.staged).toEqual([]);
      expect(result.unstaged).toEqual([
        { path: 'src/foo.ts', status: 'M' },
        { path: 'src/bar.ts', status: 'M' },
      ]);
    });
  });

  describe('multiCommitFiles / multiCommitFileSections', () => {
    it('lists the union of files with the commits that changed each, newest first, in one git call', async () => {
      const svc = new GitService('/tmp/test-repo');
      const diffCalls: string[][] = [];
      const calls: string[][] = [];
      mockExec(svc, async (args: string[], options?: { stdin?: string | Buffer }) => {
        calls.push(args);
        if (args[0] === 'stash') return '';
        if (args[0] === 'log' && args.includes('--stdin')) {
          expect(options?.stdin).toBe('c2\nc1\n');
          return '\x01c2\0\nR100\0old.txt\0a.txt\0\x01c1\0\nM\0old.txt\0A\0b.txt\0';
        }
        if (args[0] === 'diff') diffCalls.push(args);
        return '';
      });
      const files = await svc.multiCommitFiles(['c2', 'c1']);
      // One log for both commits, no per-commit parents or name-status call.
      expect(calls.filter(a => a[0] === 'log')).toHaveLength(1);
      expect(calls.some(a => a.includes('--format=%P'))).toBe(false);
      expect(files.map(f => f.path).sort()).toEqual(['a.txt', 'b.txt', 'old.txt']);
      expect(files.find(f => f.path === 'a.txt')!.commits).toEqual([{ commit: 'c2', oldPath: 'old.txt' }]);
      expect(files.find(f => f.path === 'old.txt')!.commits).toEqual([{ commit: 'c1' }]);
      // No diff is read until a file is opened.
      expect(diffCalls).toEqual([]);
    });

    it('reads every commit one by one when the batch call fails', async () => {
      const svc = new GitService('/tmp/test-repo');
      const perCommit: string[] = [];
      mockExec(svc, async (args: string[]) => {
        if (args[0] === 'log' && args.includes('--stdin')) throw new GitError('unknown option', 129, args);
        if (args.includes('--format=%P')) return 'p\n';
        if (args[0] === 'diff' && args.includes('--name-status')) { perCommit.push(args[args.length - 1]); return 'M\0a.txt\0'; }
        return '';
      });
      const files = await svc.multiCommitFiles(['c2', 'c1']);
      expect(perCommit.sort()).toEqual(['c1^..c1', 'c2^..c2']);
      expect(files[0].commits.map(c => c.commit)).toEqual(['c2', 'c1']);
    });

    it('leaves a stash out of the batch and reads it against its base', async () => {
      const svc = new GitService('/tmp/test-repo');
      let batchStdin: string | Buffer | undefined;
      const stashReads: string[] = [];
      mockExec(svc, async (args: string[], options?: { stdin?: string | Buffer }) => {
        // `stash list --format=%gd%x00%gs%x00%aI%x00%P%x00%H`
        if (args[0] === 'stash') return 'stash@{0}\0WIP\0d\0base idx\0s1\n';
        if (args[0] === 'log' && args.includes('--stdin')) {
          batchStdin = options?.stdin;
          return '\x01c1\0\nM\0a.txt\0';
        }
        if (args.includes('--format=%P')) return 'base idx\n';
        if (args[0] === 'diff' && args.includes('--name-status')) { stashReads.push(args[args.length - 1]); return 'M\0b.txt\0'; }
        return '';
      });
      const files = await svc.multiCommitFiles(['s1', 'c1']);
      expect(batchStdin).toBe('c1\n');
      expect(stashReads).toContain('base..s1');
      expect(files.find(f => f.path === 'b.txt')!.commits).toEqual([{ commit: 's1' }]);
    });

    it("reads an opened file's diff per commit, keeping a rename paired, when the batch log fails", async () => {
      const svc = new GitService('/tmp/test-repo');
      const diffArgs: string[][] = [];
      mockExec(svc, async (args: string[]) => {
        if (args[0] === 'log' && args.includes('--stdin')) throw new Error('old git');
        if (args.includes('--format=%P')) return 'p\n';
        if (args[0] === 'diff' && args.includes('--no-color')) {
          diffArgs.push(args);
          if (args.includes('c2^..c2')) return 'diff --git a/old.txt b/a.txt\nsimilarity index 90%\nrename from old.txt\nrename to a.txt\n--- a/old.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-x\n+c2\n';
          if (args.includes('c1^..c1')) return '';
        }
        return '';
      });
      const sections = await svc.multiCommitFileSections('a.txt', [{ commit: 'c2', oldPath: 'old.txt' }, { commit: 'c1' }]);
      expect(diffArgs.find(a => a.includes('c2^..c2'))!.slice(-3)).toEqual(['--', ':(literal)old.txt', ':(literal)a.txt']);
      expect(sections.map(s => s.commit)).toEqual(['c2']);
      expect(sections[0].diff.file).toBe('a.txt');
    });
  });
});
