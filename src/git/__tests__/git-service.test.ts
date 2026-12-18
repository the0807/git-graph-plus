import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GitService, GitError } from '../git-service';
import { mockExec, seedRemoteNames } from './git-service.helpers';
import { setGitBinaryPath } from '../git-binary';
import type { RebaseAction } from '../types';

describe('GitService', () => {
  let service: GitService;

  beforeEach(() => {
    service = new GitService('/tmp/test-repo');
  });

  describe('stash index validation', () => {
    it('stashApply rejects negative index', async () => {
      await expect(service.stashApply(-1)).rejects.toThrow('Invalid stash index');
    });

    it('stashPop rejects negative index', async () => {
      await expect(service.stashPop(-1)).rejects.toThrow('Invalid stash index');
    });

    it('stashDrop rejects negative index', async () => {
      await expect(service.stashDrop(-1)).rejects.toThrow('Invalid stash index');
    });

    it('stashApply rejects non-integer', async () => {
      await expect(service.stashApply(1.5)).rejects.toThrow('Invalid stash index');
    });

    it('stashApply accepts valid index', async () => {
      mockExec(service, async () => '');
      await expect(service.stashApply(0)).resolves.toBeUndefined();
    });
  });

  describe('pushTagToAllRemotes', () => {
    it('pushes tag to all remotes', async () => {
      const calls: string[][] = [];
      // Mock getRemoteNames to return two remotes
      seedRemoteNames(service, ['origin', 'upstream']);
      mockExec(service, async (args) => { calls.push(args); return ''; });

      await service.pushTagToAllRemotes('v1.0');
      expect(calls).toHaveLength(2);
      expect(calls[0]).toEqual(['push', 'origin', 'refs/tags/v1.0']);
      expect(calls[1]).toEqual(['push', 'upstream', 'refs/tags/v1.0']);
    });

    it('does nothing with no remotes', async () => {
      const calls: string[][] = [];
      seedRemoteNames(service, []);
      mockExec(service, async (args) => { calls.push(args); return ''; });

      await service.pushTagToAllRemotes('v1.0');
      expect(calls).toHaveLength(0);
    });

    it('still pushes to the other remotes when one fails, then reports it', async () => {
      const calls: string[][] = [];
      seedRemoteNames(service, ['origin', 'upstream']);
      mockExec(service, async (args) => {
        calls.push(args);
        if (args[1] === 'origin') throw new GitError('fatal: unable to access', 128, args);
        return '';
      });

      await expect(service.pushTagToAllRemotes('v1.0')).rejects.toThrow('unable to access');
      expect(calls.map(c => c[1])).toEqual(['origin', 'upstream']);
    });
  });

  describe('deleteTagFromAllRemotes', () => {
    it('deletes the tag from every remote', async () => {
      const calls: string[][] = [];
      seedRemoteNames(service, ['origin', 'upstream']);
      mockExec(service, async (args) => { calls.push(args); return ''; });

      await service.deleteTagFromAllRemotes('v1.0');
      expect(calls).toHaveLength(2);
      expect(calls[0]).toEqual(['push', 'origin', ':refs/tags/v1.0']);
      expect(calls[1]).toEqual(['push', 'upstream', ':refs/tags/v1.0']);
    });

    it('skips remotes that do not have the tag and keeps deleting from the rest', async () => {
      const calls: string[][] = [];
      seedRemoteNames(service, ['origin', 'upstream']);
      mockExec(service, async (args) => {
        calls.push(args);
        if (args[1] === 'origin') {
          throw new GitError("error: unable to delete 'v1.0': remote ref does not exist", 1, args);
        }
        return '';
      });

      // origin lacks the tag (no-op), upstream still gets deleted — no throw.
      await expect(service.deleteTagFromAllRemotes('v1.0')).resolves.toBeUndefined();
      expect(calls).toHaveLength(2);
    });

    it('surfaces non-skippable errors after attempting every remote', async () => {
      const calls: string[][] = [];
      seedRemoteNames(service, ['origin', 'upstream']);
      mockExec(service, async (args) => {
        calls.push(args);
        if (args[1] === 'origin') {
          throw new GitError('fatal: Authentication failed', 128, args);
        }
        return '';
      });

      await expect(service.deleteTagFromAllRemotes('v1.0')).rejects.toThrow('Authentication failed');
      // upstream was still attempted even though origin failed.
      expect(calls).toHaveLength(2);
    });

    it('does nothing with no remotes', async () => {
      const calls: string[][] = [];
      seedRemoteNames(service, []);
      mockExec(service, async (args) => { calls.push(args); return ''; });

      await service.deleteTagFromAllRemotes('v1.0');
      expect(calls).toHaveLength(0);
    });

    it('aggregates errors when more than one remote fails', async () => {
      seedRemoteNames(service, ['origin', 'upstream']);
      mockExec(service, async (args) => {
        throw new GitError(`fatal: failed for ${args[1]}`, 128, args);
      });

      await expect(service.deleteTagFromAllRemotes('v1.0')).rejects.toThrow(AggregateError);
    });
  });

  describe('setExtraEnv', () => {
    it('stores extra environment variables', () => {
      service.setExtraEnv({ GIT_ASKPASS: '/usr/bin/askpass' });
      expect((service as any).extraEnv).toEqual({ GIT_ASKPASS: '/usr/bin/askpass' });
    });
  });

  describe('GitError', () => {
    it('formats error message correctly', () => {
      const err = new GitError('not a git repo', 128, ['status']);
      expect(err.message).toContain('git status failed');
      expect(err.message).toContain('exit 128');
      expect(err.stderr).toBe('not a git repo');
      expect(err.exitCode).toBe(128);
    });
  });

  describe('ref safety validation', () => {
    it('checkout rejects ref starting with -', async () => {
      await expect(service.checkout('-foo')).rejects.toThrow("must not start with '-'");
    });

    it('merge rejects ref starting with --', async () => {
      await expect(service.merge('--hack')).rejects.toThrow("must not start with '-'");
    });

    it('rebase rejects ref starting with -', async () => {
      await expect(service.rebase('-upload-pack=attacker')).rejects.toThrow("must not start with '-'");
    });

    it('cherryPick rejects hash starting with -', async () => {
      await expect(service.cherryPick('-foo')).rejects.toThrow("must not start with '-'");
    });

    it('revert rejects hash starting with -', async () => {
      await expect(service.revert('-foo')).rejects.toThrow("must not start with '-'");
    });

    it('commitFixup rejects hash starting with -', async () => {
      await expect(service.commitFixup('-foo')).rejects.toThrow("must not start with '-'");
    });

    it('commitSquash rejects hash starting with -', async () => {
      await expect(service.commitSquash('-foo')).rejects.toThrow("must not start with '-'");
    });

    it('commitAmendFixup rejects hash starting with -', async () => {
      await expect(service.commitAmendFixup('-foo', 'msg')).rejects.toThrow("must not start with '-'");
    });

    it('commitAmendFixup rejects an empty message', async () => {
      await expect(service.commitAmendFixup('abc1234', '  \n ')).rejects.toThrow('must not be empty');
    });

    it('reset rejects ref starting with -', async () => {
      await expect(service.reset('-foo', 'hard')).rejects.toThrow("must not start with '-'");
    });

    it('interactiveRebase rejects base starting with -', async () => {
      await expect(service.interactiveRebase('-foo', [])).rejects.toThrow("must not start with '-'");
    });

    it('interactiveRebase rejects base of --hack', async () => {
      await expect(service.interactiveRebase('--hack', [])).rejects.toThrow("must not start with '-'");
    });

    it('fetch, pull and push reject a remote or branch starting with -', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await expect(service.fetch('--upload-pack=x')).rejects.toThrow("must not start with '-'");
      await expect(service.pull('-o', 'main')).rejects.toThrow("must not start with '-'");
      await expect(service.pull('origin', '--rebase=x')).rejects.toThrow("must not start with '-'");
      await expect(service.push('--receive-pack=x', 'main')).rejects.toThrow("must not start with '-'");
      await expect(service.push('origin', '-f')).rejects.toThrow("must not start with '-'");
      expect(calls).toEqual([]);
    });

    it('worktreeAdd and worktreeRemove reject a path starting with -', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await expect(service.worktreeAdd('--lock', 'main')).rejects.toThrow("must not start with '-'");
      await expect(service.worktreeRemove('-f')).rejects.toThrow("must not start with '-'");
      expect(calls).toEqual([]);
    });

    it('checkout rejects empty ref', async () => {
      await expect(service.checkout('')).rejects.toThrow('Invalid ref');
    });

    it('checkout accepts normal branch name', async () => {
      mockExec(service, async () => '');
      await expect(service.checkout('main')).resolves.toBeUndefined();
    });

    it('checkout passes --merge when merge option set', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.checkout('main', { merge: true });
      expect(calls[0]).toContain('--merge');
      expect(calls[0]).toContain('main');
    });

    it('checkout passes --force when force option set', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.checkout('main', { force: true });
      expect(calls[0]).toContain('--force');
      expect(calls[0]).not.toContain('--merge');
    });

    it('checkout uses plain form by default', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.checkout('main');
      expect(calls[0]).not.toContain('--force');
      expect(calls[0]).not.toContain('--merge');
    });

    it('interactiveRebase accepts normal base', async () => {
      // Avoid actually running the spawn/rebase; just verify the ref check passes and
      // the action validator catches a bad action before spawn. The cast stands
      // in for a webview that sends something the type doesn't allow.
      await expect(service.interactiveRebase('main', [{ action: 'nope' as RebaseAction, hash: 'abc123', subject: 'test' }]))
        .rejects.toThrow('Invalid rebase action');
    });

    it('log rejects options.branches starting with -', async () => {
      await expect(service.log({ branches: ['-foo'] })).rejects.toThrow("must not start with '-'");
    });

    it('diffCommits rejects ref1 starting with -', async () => {
      await expect(service.diffCommits('-foo', 'HEAD')).rejects.toThrow("must not start with '-'");
    });

    it('addRemote rejects url starting with -', async () => {
      await expect(service.addRemote('origin', '--upload-pack=attacker')).rejects.toThrow("must not start with '-'");
    });

    it('setUpstream rejects remote starting with -', async () => {
      await expect(service.setUpstream('main', '-foo', 'main')).rejects.toThrow("must not start with '-'");
    });

    it('worktreeAdd rejects branch starting with -', async () => {
      await expect(service.worktreeAdd('/tmp/wt', '-foo')).rejects.toThrow("must not start with '-'");
    });

    it('worktreeAdd rejects newBranch starting with -', async () => {
      await expect(service.worktreeAdd('/tmp/wt', undefined, '-foo')).rejects.toThrow("must not start with '-'");
    });

    it('bisectStart rejects bad starting with -', async () => {
      await expect(service.bisectStart('-foo')).rejects.toThrow("must not start with '-'");
    });

    it('bisectGood rejects ref starting with -', async () => {
      await expect(service.bisectGood('-foo')).rejects.toThrow("must not start with '-'");
    });

    it('deleteRemoteBranch rejects name starting with -', async () => {
      await expect(service.deleteRemoteBranch('-foo')).rejects.toThrow("must not start with '-'");
    });

    it('pushTag rejects remote starting with -', async () => {
      await expect(service.pushTag('v1.0', '-foo')).rejects.toThrow("must not start with '-'");
    });

    it('getImageBase64 rejects absolute filePath', async () => {
      await expect(service.getImageBase64('main', '/etc/passwd')).rejects.toThrow('Unsafe path');
    });

    it('getImageBase64 rejects parent traversal in filePath', async () => {
      await expect(service.getImageBase64('main', '../secret')).rejects.toThrow('Unsafe path');
    });

    it('getImageBase64 rejects a Windows absolute filePath', async () => {
      await expect(service.getImageBase64('main', 'C:\\secret.png')).rejects.toThrow('Unsafe path');
    });

    it('getImageBase64 rejects empty filePath', async () => {
      await expect(service.getImageBase64('main', '')).rejects.toThrow('Invalid path');
    });
  });

  describe('cherry-pick command construction', () => {
    it('checks every picked commit for a merge in one git call (#99)', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => {
        calls.push(args);
        return args[0] === 'rev-list' ? 'bbbbbbb\n' : '';
      });

      await service.cherryPick(['aaaaaaa', 'bbbbbbb', 'ccccccc']);

      expect(calls.filter(c => c[0] !== 'cherry-pick')).toEqual([
        ['rev-list', '--no-walk', '--min-parents=2', 'aaaaaaa', 'bbbbbbb', 'ccccccc', '--'],
      ]);
      expect(calls.find(c => c[0] === 'cherry-pick')).toEqual(['cherry-pick', '-m', '1', 'aaaaaaa', 'bbbbbbb', 'ccccccc']);
    });
  });

  describe('revert command construction', () => {
    function mockWithParents(parents: string) {
      const calls: string[][] = [];
      mockExec(service, async (args) => {
        calls.push(args);
        // anyMergeCommit: rev-list --no-walk --min-parents=2 lists the hash only for a merge
        if (args[0] === 'rev-list' && args.includes('--min-parents=2')) {
          return parents.split(' ').length > 1 ? `${args[args.length - 2]}\n` : '';
        }
        return '';
      });
      return calls;
    }

    it('reverts a non-merge commit without a mainline', async () => {
      const calls = mockWithParents('parent1');

      await service.revert('abc1234');
      const revertCall = calls.find(c => c[0] === 'revert');
      expect(revertCall).toEqual(['revert', 'abc1234']);
    });

    it('reverts a merge commit with mainline -m 1 (#99)', async () => {
      const calls = mockWithParents('parent1 parent2');

      await service.revert('47ad415');
      const revertCall = calls.find(c => c[0] === 'revert');
      // Without -m, git fails: "commit ... is a merge but no -m option was given."
      expect(revertCall).toEqual(['revert', '-m', '1', '47ad415']);
    });

    it('keeps --no-commit and mainline -m 1 when reverting a merge', async () => {
      const calls = mockWithParents('parent1 parent2 parent3');

      await service.revert('47ad415', { noCommit: true });
      const revertCall = calls.find(c => c[0] === 'revert');
      expect(revertCall).toEqual(['revert', '--no-commit', '-m', '1', '47ad415']);
    });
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

  describe('getRemoteWebSourceUrl', () => {
    it("doesn't ask git to rewrite a configured URL it can use as is", async () => {
      const svc = new GitService('/tmp/test-repo');
      const calls: string[][] = [];
      mockExec(svc, async (args: string[]) => {
        calls.push(args);
        return args[0] === 'config' ? 'git@github.com:acme/widgets.git\n' : '';
      });
      expect(await svc.getRemoteWebSourceUrl('origin')).toBe('git@github.com:acme/widgets.git');
      expect(calls.filter(c => c[0] === 'remote')).toEqual([]);
    });
  });

  describe('getOperationState', () => {
    it('reads MERGE_HEAD, CHERRY_PICK_HEAD and REVERT_HEAD with one git call', async () => {
      const svc = new GitService('/tmp/no-such-repo');
      const calls: string[][] = [];
      mockExec(svc, async (args: string[]) => {
        calls.push(args);
        return 'MERGE_HEAD missing\nabc123 commit 200\nREVERT_HEAD missing\n';
      });
      expect(await svc.getOperationState()).toEqual({ type: 'cherry-pick' });
      expect(calls).toEqual([['cat-file', '--batch-check']]);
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

  describe('auth retry (execWithAuthRetry / isAuthError)', () => {
    // The auth retry plumbing was added in dfd8af6 to drive VS Code's askpass
    // when the credential helper has nothing cached. Regression coverage for
    // the heuristic and the retry-once contract lives here.

    function callIsAuthError(stderr: string): boolean {
      return (service as any).isAuthError(new GitError(stderr, 128, ['push']));
    }

    it('isAuthError matches HTTP credential failures', () => {
      expect(callIsAuthError('fatal: Authentication failed for https://github.com/foo/bar')).toBe(true);
      expect(callIsAuthError('fatal: could not read Username for https://github.com')).toBe(true);
      expect(callIsAuthError('fatal: could not read Password for https://github.com')).toBe(true);
      expect(callIsAuthError('fatal: terminal prompts disabled')).toBe(true);
      expect(callIsAuthError('remote: Invalid username or password')).toBe(true);
      expect(callIsAuthError('Authentication required')).toBe(true);
      expect(callIsAuthError('HTTP Basic: Access denied')).toBe(true);
    });

    it('isAuthError does NOT match SSH key failures (askpass cannot help)', () => {
      expect(callIsAuthError('Permission denied (publickey).')).toBe(false);
      expect(callIsAuthError('fatal: Could not read from remote repository.')).toBe(false);
    });

    it('isAuthError returns false for non-GitError', () => {
      expect((service as any).isAuthError(new Error('boom'))).toBe(false);
      expect((service as any).isAuthError('string error')).toBe(false);
    });

    it('execWithAuthRetry runs network commands on the longer network timeout', async () => {
      let seenTimeout: number | undefined;
      (service as any).exec = async (_args: string[], opts?: { timeout?: number }) => {
        seenTimeout = opts?.timeout;
        return '';
      };
      // Default local timeout is 60s; network ops should get a much larger one.
      await (service as any).execWithAuthRetry(['fetch', 'origin']);
      expect(seenTimeout).toBeGreaterThanOrEqual(600_000);
    });

    it('execWithAuthRetry passes through non-auth errors without invoking handler', async () => {
      const handler = vi.fn(async () => true);
      service.setAuthRetryHandler(handler);
      mockExec(service, async () => { throw new GitError('fatal: bad object', 128, ['fetch']); });

      await expect((service as any).execWithAuthRetry(['fetch'])).rejects.toThrow('bad object');
      expect(handler).not.toHaveBeenCalled();
    });

    it('execWithAuthRetry throws original error when no handler registered', async () => {
      mockExec(service, async () => { throw new GitError('fatal: Authentication failed', 128, ['push']); });

      await expect((service as any).execWithAuthRetry(['push'])).rejects.toThrow('Authentication failed');
    });

    it('execWithAuthRetry throws when handler returns false (no retry possible)', async () => {
      const handler = vi.fn(async () => false);
      service.setAuthRetryHandler(handler);
      let calls = 0;
      mockExec(service, async () => { calls++; throw new GitError('fatal: Authentication failed', 128, ['push']); });

      await expect((service as any).execWithAuthRetry(['push'], 'origin')).rejects.toThrow('Authentication failed');
      expect(handler).toHaveBeenCalledWith('origin');
      expect(calls).toBe(1); // no retry
    });

    it('execWithAuthRetry retries exactly once when handler returns true', async () => {
      const handler = vi.fn(async () => true);
      service.setAuthRetryHandler(handler);
      let calls = 0;
      mockExec(service, async () => {
        calls++;
        if (calls === 1) throw new GitError('fatal: Authentication failed', 128, ['push']);
        return 'ok';
      });

      const result = await (service as any).execWithAuthRetry(['push'], 'origin');
      expect(result).toBe('ok');
      expect(handler).toHaveBeenCalledTimes(1);
      expect(calls).toBe(2);
    });

    it('execWithAuthRetry surfaces second failure (does not retry twice)', async () => {
      service.setAuthRetryHandler(async () => true);
      let calls = 0;
      mockExec(service, async () => {
        calls++;
        throw new GitError('fatal: Authentication failed', 128, ['push']);
      });

      await expect((service as any).execWithAuthRetry(['push'])).rejects.toThrow('Authentication failed');
      expect(calls).toBe(2); // exactly one retry, then surface
    });

    it('execWithAuthRetry swallows handler exceptions and treats them as "no retry"', async () => {
      service.setAuthRetryHandler(async () => { throw new Error('askpass crashed'); });
      let calls = 0;
      mockExec(service, async () => {
        calls++;
        throw new GitError('fatal: Authentication failed', 128, ['push']);
      });

      await expect((service as any).execWithAuthRetry(['push'])).rejects.toThrow('Authentication failed');
      expect(calls).toBe(1); // handler threw → no retry
    });

    it('fetch goes through the auth retry path', async () => {
      let attempts = 0;
      mockExec(service, async (args) => {
        attempts++;
        if (attempts === 1) throw new GitError('fatal: Authentication failed', 128, args);
        return '';
      });
      service.setAuthRetryHandler(async () => true);
      await service.fetch('origin');
      expect(attempts).toBe(2);
    });

    it('setAuthRetryHandler(null) clears a previously registered handler', async () => {
      let attempts = 0;
      mockExec(service, async (args) => {
        attempts++;
        throw new GitError('Authentication failed', 128, args);
      });
      service.setAuthRetryHandler(async () => true);
      service.setAuthRetryHandler(null);
      await expect(service.fetch('origin')).rejects.toThrow();
      expect(attempts).toBe(1);
    });
  });

  describe('merge / push / fetch / rebase / stashSave option flags', () => {
    let calls: string[][];
    beforeEach(() => {
      calls = [];
      seedRemoteNames(service, []);
      mockExec(service, async (args) => { calls.push(args); return ''; });
    });

    it('merge passes --ff-only', async () => {
      await service.merge('main', { ffOnly: true });
      expect(calls[0]).toContain('--ff-only');
    });

    it('merge passes --squash, checks something is staged, then commits via separate exec', async () => {
      mockExec(service, async (args) => {
        calls.push(args);
        // `diff --cached --quiet` exits 1 when the squash staged changes.
        if (args[0] === 'diff') throw new GitError('', 1, args);
        return '';
      });
      await expect(service.merge('feature', { squash: true })).resolves.toBe('merged');
      expect(calls[0]).toContain('--squash');
      expect(calls[1]).toEqual(['diff', '--cached', '--quiet']);
      expect(calls[2]).toEqual(['commit', '--no-edit']);
    });

    it('commitFixup runs commit --fixup <hash>', async () => {
      await service.commitFixup('abc1234');
      expect(calls[0]).toEqual(['commit', '--fixup', 'abc1234']);
    });

    it('commitSquash runs commit --squash <hash>', async () => {
      await service.commitSquash('abc1234');
      expect(calls[0]).toEqual(['commit', '--squash', 'abc1234']);
    });

    it('push passes --force when force=force', async () => {
      await service.push('origin', 'main', { force: 'force' });
      expect(calls[0]).toContain('--force');
      expect(calls[0]).not.toContain('--force-with-lease');
    });

    it('push passes --force-with-lease and --force-if-includes when force=with-lease', async () => {
      // An autofetch keeps the lease's remote-tracking ref current, so the
      // lease alone would overwrite commits never seen locally.
      await service.push('origin', 'main', { force: 'with-lease' });
      expect(calls[0].slice(0, 3)).toEqual(['push', '--force-with-lease', '--force-if-includes']);
      expect(calls[0]).not.toContain('--force');
    });

    it('push leaves out --force-if-includes when git is too old to tell', async () => {
      setGitBinaryPath('/nonexistent/git-for-version-probe');
      try {
        await service.push('origin', 'main', { force: 'with-lease' });
      } finally {
        setGitBinaryPath(null);
      }
      expect(calls[0].slice(0, 3)).toEqual(['push', '--force-with-lease', 'origin']);
    });

    it('push uses refs/heads/<branch> refspec to disambiguate tag/branch collisions', async () => {
      await service.push('origin', 'main');
      expect(calls[0]).toContain('refs/heads/main');
      expect(calls[0]).not.toContain('main'); // bare 'main' would be ambiguous
    });

    it('fetch --all when no remote given', async () => {
      await service.fetch();
      expect(calls[0]).toContain('--all');
      expect(calls[0]).toContain('--progress');
    });

    it('fetch passes --prune', async () => {
      await service.fetch('origin', { prune: true });
      expect(calls[0]).toContain('--prune');
    });

    it('rebase passes --autostash, or --no-autostash for an explicit false', async () => {
      await service.rebase('main', { autostash: true });
      expect(calls[0]).toContain('--autostash');
      await service.rebase('main', { autostash: false });
      expect(calls[1]).toContain('--no-autostash');
      await service.rebase('main');
      expect(calls[2]).not.toContain('--no-autostash');
    });

    it('stashSave passes -m, --include-untracked, --keep-index', async () => {
      await service.stashSave('wip', true, true);
      expect(calls[0]).toContain('-m');
      expect(calls[0]).toContain('wip');
      expect(calls[0]).toContain('--include-untracked');
      expect(calls[0]).toContain('--keep-index');
    });

    it('worktreeAdd passes -b for newBranch', async () => {
      await service.worktreeAdd('/tmp/wt', undefined, 'new-branch');
      expect(calls[0]).toContain('-b');
      expect(calls[0]).toContain('new-branch');
    });

    it('worktreeRemove passes --force when force=true', async () => {
      await service.worktreeRemove('/tmp/wt', true);
      expect(calls[0]).toContain('--force');
    });

    it('createTag (annotated) passes -a -m', async () => {
      await service.createTag('v1.0', undefined, 'release notes');
      expect(calls[0]).toContain('-a');
      expect(calls[0]).toContain('-m');
      expect(calls[0]).toContain('release notes');
    });
  });

  describe('pushCommit', () => {
    let calls: string[][];
    let pushDefault: string | null;
    let upstreamRef: string;
    const pushCalls = () => calls.filter(a => a[0] === 'push');
    beforeEach(() => {
      calls = [];
      pushDefault = null;
      upstreamRef = '';
      mockExec(service, async (args) => {
        calls.push(args);
        if (args[0] === 'config' && args.includes('push.default')) {
          if (pushDefault === null) throw new GitError('', 1, args); // unset key
          return `${pushDefault}\n`;
        }
        if (args[0] === 'for-each-ref') return `${upstreamRef}\n`;
        return '';
      });
    });
    const onBranch = (name: string, upstream?: string) => {
      (service as any).branches = async () => [{ name, current: true, upstream, ahead: 2, behind: 0, hash: 'abc' }];
    };

    it('pushes the commit to the upstream ref', async () => {
      onBranch('feature', 'origin/feature');
      upstreamRef = 'origin\0refs/heads/feature';
      await service.pushCommit('c0ffee', undefined, { force: 'with-lease' });
      expect(pushCalls()).toEqual([['push', '--force-with-lease', '--force-if-includes', 'origin', 'c0ffee:refs/heads/feature']]);
    });

    it('follows a differently named upstream when push.default=upstream', async () => {
      onBranch('local', 'origin/remote-name');
      pushDefault = 'upstream';
      upstreamRef = 'origin\0refs/heads/remote-name';
      await service.pushCommit('c0ffee');
      expect(pushCalls()).toEqual([['push', 'origin', 'c0ffee:refs/heads/remote-name']]);
    });

    it('pushes a renamed branch under its own name (#97)', async () => {
      onBranch('renamed', 'team/fork/feature');
      upstreamRef = 'team/fork\0refs/heads/feature';
      await service.pushCommit('c0ffee');
      expect(pushCalls()).toEqual([['push', 'team/fork', 'c0ffee:refs/heads/renamed']]);
    });

    it('pushes to <remote>/<branch> when a remote is given', async () => {
      onBranch('feature', 'origin/feature');
      await service.pushCommit('c0ffee', 'fork');
      expect(pushCalls()).toEqual([['push', 'fork', 'c0ffee:refs/heads/feature']]);
    });

    it('falls back to the only remote without an upstream, and skips with several or none', async () => {
      onBranch('feature');
      seedRemoteNames(service, ['fork']);
      await service.pushCommit('c0ffee');
      expect(pushCalls()).toEqual([['push', 'fork', 'c0ffee:refs/heads/feature']]);

      seedRemoteNames(service, ['upstream', 'origin']);
      expect(await service.pushCommit('c0ffee')).toEqual({ pushed: false, reason: 'ambiguous-remote' });
      expect(pushCalls()).toHaveLength(1);

      seedRemoteNames(service, []);
      expect(await service.pushCommit('c0ffee')).toEqual({ pushed: false, reason: 'no-remote' });
    });

    it('rejects a flag-like hash and a detached HEAD', async () => {
      onBranch('feature', 'origin/feature');
      await expect(service.pushCommit('--delete')).rejects.toThrow();
      (service as any).branches = async () => [];
      await expect(service.pushCommit('c0ffee')).rejects.toThrow(/detached/);
      expect(pushCalls()).toHaveLength(0);
    });
  });

  describe('pushCurrentBranch', () => {
    let calls: string[][];
    // Responses for the upstream probes in renamedUpstreamRemote.
    let pushDefault: string | null;
    let upstreamRef: string;
    const pushCalls = () => calls.filter(a => a[0] === 'push');
    beforeEach(() => {
      calls = [];
      pushDefault = null;
      upstreamRef = '';
      mockExec(service, async (args) => {
        calls.push(args);
        if (args[0] === 'config' && args.includes('push.default')) {
          if (pushDefault === null) throw new GitError('', 1, args); // unset key
          return `${pushDefault}\n`;
        }
        if (args[0] === 'for-each-ref') return `${upstreamRef}\n`;
        return '';
      });
    });

    it('pushes to upstream with no remote/branch args when upstream exists', async () => {
      (service as any).branches = async () => [
        { name: 'feature', current: true, upstream: 'origin/feature', ahead: 1, behind: 0, hash: 'abc' },
      ];
      upstreamRef = 'origin\0refs/heads/feature';
      await service.pushCurrentBranch({ force: 'with-lease' });
      expect(pushCalls()).toHaveLength(1);
      expect(pushCalls()[0]).toContain('--force-with-lease');
      // upstream case mirrors PushModal: no explicit remote/refspec
      expect(pushCalls()[0].some(a => a.startsWith('refs/heads/'))).toBe(false);
    });

    it('publishes the renamed branch and retargets upstream when the upstream ref name differs', async () => {
      // `git branch -m old new` keeps branch.new.merge = refs/heads/old, so a
      // bare `git push` fails with "The upstream branch of your current branch
      // does not match". The renamed branch must be published under its new
      // name, with -u retargeting the upstream so later pushes work.
      (service as any).branches = async () => [
        { name: 'feature-renamed', current: true, upstream: 'origin/feature', ahead: 1, behind: 0, hash: 'abc' },
      ];
      upstreamRef = 'origin\0refs/heads/feature';
      await service.pushCurrentBranch({ force: 'with-lease' });
      expect(pushCalls()).toHaveLength(1);
      expect(pushCalls()[0]).toEqual(['push', '--force-with-lease', '--force-if-includes', '-u', 'origin', 'refs/heads/feature-renamed']);
    });

    it('uses the remote name from git when it contains a slash', async () => {
      (service as any).branches = async () => [
        { name: 'renamed', current: true, upstream: 'team/fork/feature', ahead: 1, behind: 0, hash: 'abc' },
      ];
      upstreamRef = 'team/fork\0refs/heads/feature';
      await service.pushCurrentBranch();
      expect(pushCalls()[0]).toEqual(['push', '-u', 'team/fork', 'refs/heads/renamed']);
    });

    it('treats push.default=simple like unset', async () => {
      (service as any).branches = async () => [
        { name: 'renamed', current: true, upstream: 'origin/feature', ahead: 1, behind: 0, hash: 'abc' },
      ];
      pushDefault = 'simple';
      upstreamRef = 'origin\0refs/heads/feature';
      await service.pushCurrentBranch();
      expect(pushCalls()[0]).toEqual(['push', '-u', 'origin', 'refs/heads/renamed']);
    });

    it('keeps a bare push when push.default is not simple', async () => {
      // push.default=upstream intentionally pushes to a differently named upstream.
      (service as any).branches = async () => [
        { name: 'renamed', current: true, upstream: 'origin/feature', ahead: 1, behind: 0, hash: 'abc' },
      ];
      pushDefault = 'upstream';
      upstreamRef = 'origin\0refs/heads/feature';
      await service.pushCurrentBranch();
      expect(pushCalls()[0]).toEqual(['push']);
    });

    it('keeps a bare push when the upstream is a local branch', async () => {
      (service as any).branches = async () => [
        { name: 'topic', current: true, upstream: 'main', ahead: 1, behind: 0, hash: 'abc' },
      ];
      upstreamRef = '.\0refs/heads/main';
      await service.pushCurrentBranch();
      expect(pushCalls()[0]).toEqual(['push']);
    });

    it('sets upstream and pushes to default remote when no upstream', async () => {
      (service as any).branches = async () => [
        { name: 'feature', current: true, ahead: 0, behind: 0, hash: 'abc' },
      ];
      seedRemoteNames(service, ['origin']);
      await service.pushCurrentBranch({ force: 'with-lease' });
      expect(calls.filter(c => c[0] === 'push')).toHaveLength(1);
      expect(calls.find(c => c[0] === 'push')).toContain('-u');
      expect(calls.find(c => c[0] === 'push')).toContain('origin');
      expect(calls.find(c => c[0] === 'push')).toContain('refs/heads/feature');
      expect(calls.find(c => c[0] === 'push')).toContain('--force-with-lease');
    });

    it('does not guess between several remotes, origin included, when none is configured', async () => {
      (service as any).branches = async () => [
        { name: 'feature', current: true, ahead: 0, behind: 0, hash: 'abc' },
      ];
      seedRemoteNames(service, ['origin', 'upstream']);
      expect(await service.pushCurrentBranch()).toEqual({ pushed: false, reason: 'ambiguous-remote' });
      expect(calls.filter(c => c[0] === 'push')).toHaveLength(0);
    });

    it('skips push when there are no remotes', async () => {
      (service as any).branches = async () => [
        { name: 'feature', current: true, ahead: 0, behind: 0, hash: 'abc' },
      ];
      seedRemoteNames(service, []);
      const result = await service.pushCurrentBranch();
      expect(calls).toHaveLength(0);
      expect(result).toEqual({ pushed: false, reason: 'no-remote' });
    });

    it('throws when there is no current branch (detached HEAD)', async () => {
      (service as any).branches = async () => [
        { name: 'main', current: false, ahead: 0, behind: 0, hash: 'abc' },
      ];
      await expect(service.pushCurrentBranch()).rejects.toThrow('current branch');
    });
  });

  describe('publishBranch', () => {
    let calls: string[][];
    beforeEach(() => {
      calls = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
    });

    it('pushes the named branch with -u to the default remote', async () => {
      seedRemoteNames(service, ['origin']);
      await service.publishBranch('feature/x');
      expect(calls.filter(c => c[0] === 'push')).toHaveLength(1);
      expect(calls.find(c => c[0] === 'push')).toContain('-u');
      expect(calls.find(c => c[0] === 'push')).toContain('origin');
      expect(calls.find(c => c[0] === 'push')).toContain('refs/heads/feature/x');
    });

    it('uses the only remote even when it is not called origin', async () => {
      seedRemoteNames(service, ['fork']);
      await service.publishBranch('feature/x');
      expect(calls.find(c => c[0] === 'push')).toContain('fork');
    });

    it('does not guess between several remotes when none is configured', async () => {
      seedRemoteNames(service, ['origin', 'fork']);
      expect(await service.publishBranch('feature/x')).toEqual({ pushed: false, reason: 'ambiguous-remote' });
      await expect(service.pushAllTags()).rejects.toMatchObject({ reason: 'ambiguous-remote' });
      expect(calls.filter(c => c[0] === 'push')).toHaveLength(0);
    });

    it('follows git: branch.<name>.pushRemote, then remote.pushDefault, then branch.<name>.remote', async () => {
      seedRemoteNames(service, ['origin', 'fork', 'upstream']);
      const cfg: Record<string, string> = { 'remote.pushDefault': 'fork', 'branch.main.remote': 'upstream' };
      mockExec(service, async (args) => {
        calls.push(args);
        if (args[0] === 'symbolic-ref') return 'main\n';
        if (args[0] === 'config') return cfg[args[2]] ?? '';
        return '';
      });
      await service.publishBranch('feature/x');
      expect(calls.find(c => c[0] === 'push')).toContain('fork');

      cfg['branch.main.pushRemote'] = 'upstream';
      calls.length = 0;
      await service.pushTag('v1');
      expect(calls.find(c => c[0] === 'push')).toEqual(['push', 'upstream', 'refs/tags/v1']);

      delete cfg['branch.main.pushRemote'];
      delete cfg['remote.pushDefault'];
      calls.length = 0;
      await service.deleteRemoteBranch('old');
      expect(calls.find(c => c[0] === 'push')).toEqual(['push', 'upstream', '--delete', 'refs/heads/old']);
    });

    it('ignores a push destination that is a URL rather than a named remote', async () => {
      seedRemoteNames(service, ['origin', 'fork']);
      mockExec(service, async (args) => {
        calls.push(args);
        if (args[0] === 'config' && args[2] === 'remote.pushDefault') return 'https://example.com/r.git\n';
        if (args[0] === 'symbolic-ref') return 'main\n';
        if (args[0] === 'config' && args[2] === 'branch.main.remote') return 'fork\n';
        return '';
      });
      await service.pushAllTags();
      expect(calls.find(c => c[0] === 'push')).toEqual(['push', 'fork', '--tags']);
    });

    it('skips when there are no remotes', async () => {
      seedRemoteNames(service, []);
      const result = await service.publishBranch('feature/x');
      expect(calls).toHaveLength(0);
      expect(result).toEqual({ pushed: false, reason: 'no-remote' });
    });
  });

  describe('shared ref reads', () => {
    const slowBranches = () => {
      let calls = 0;
      mockExec(service, async (args) => {
        if (args[0] !== 'for-each-ref') return '';
        calls++;
        await new Promise(r => setTimeout(r, 20));
        return '';
      });
      return () => calls;
    };

    it('joins a read already running', async () => {
      const calls = slowBranches();
      await Promise.all([service.branches(), service.branches()]);
      expect(calls()).toBe(1);
    });

    // A sidebar refresh could start for-each-ref halfway through a rebase; the
    // panel's refresh after the rebase joined it and drew the refs from before.
    it('does not join a read started before invalidateReads', async () => {
      const calls = slowBranches();
      const before = service.branches();
      service.invalidateReads();
      await Promise.all([before, service.branches()]);
      expect(calls()).toBe(2);
    });

    it('invalidates the reads of every instance on the same repo', async () => {
      const other = new GitService(service.rootPath);
      const calls = slowBranches();
      mockExec(other, async () => '');
      const before = service.branches();
      other.invalidateReads();
      await Promise.all([before, service.branches()]);
      expect(calls()).toBe(2);
    });
  });

  describe('getRemoteNames caching', () => {
    it('returns cached value within TTL window', async () => {
      let execCalls = 0;
      mockExec(service, async (args) => {
        if (args[0] === 'remote') execCalls++;
        return 'origin\nupstream\n';
      });
      const first = await (service as any).getRemoteNames();
      const second = await (service as any).getRemoteNames();
      expect(first).toEqual(['origin', 'upstream']);
      expect(second).toEqual(['origin', 'upstream']);
      expect(execCalls).toBe(1); // second call hit the cache
    });

    it('dedupes concurrent callers onto one git remote', async () => {
      let execCalls = 0;
      mockExec(service, async (args) => {
        if (args[0] === 'remote') execCalls++;
        // Simulate slow git so concurrent callers race.
        await new Promise(r => setTimeout(r, 20));
        return 'origin\n';
      });
      const [a, b, c] = await Promise.all([
        (service as any).getRemoteNames(),
        (service as any).getRemoteNames(),
        (service as any).getRemoteNames(),
      ]);
      expect(a).toEqual(['origin']);
      expect(b).toEqual(['origin']);
      expect(c).toEqual(['origin']);
      // Three concurrent callers but only one git invocation.
      expect(execCalls).toBe(1);
    });

    it('a remote added through one instance reaches the other instances of that repo', async () => {
      const panel = new GitService('/tmp/remote-cache-shared');
      const sidebar = new GitService('/tmp/remote-cache-shared');
      let remotes = 'origin\n';
      const git = async (args: string[]) => {
        if (args[0] === 'remote' && args[1] === 'add') { remotes += `${args[2]}\n`; return ''; }
        return args[0] === 'remote' ? remotes : '';
      };
      mockExec(panel, git);
      mockExec(sidebar, git);
      expect(await (sidebar as any).getRemoteNames()).toEqual(['origin']);

      await panel.addRemote('upstream', 'https://example.com/u.git');

      expect(await (sidebar as any).getRemoteNames()).toEqual(['origin', 'upstream']);
    });

    it('reads the list again after a remote is removed', async () => {
      let remotes = 'origin\nfork\n';
      mockExec(service, async (args) => {
        if (args[0] === 'remote' && args[1] === 'remove') { remotes = 'origin\n'; return ''; }
        return args[0] === 'remote' ? remotes : '';
      });
      expect(await (service as any).getRemoteNames()).toEqual(['origin', 'fork']);
      await service.removeRemote('fork');
      expect(await (service as any).getRemoteNames()).toEqual(['origin']);
    });

    it('does not cache a list read while a remote was being added', async () => {
      let release!: (v: string) => void;
      let reads = 0;
      mockExec(service, async (args) => {
        if (args[0] === 'remote' && args.length === 1) {
          reads++;
          return reads === 1 ? new Promise<string>(r => { release = r; }) : 'origin\nupstream\n';
        }
        return '';
      });
      const stale = (service as any).getRemoteNames();
      await service.addRemote('upstream', 'https://example.com/u.git');
      release('origin\n');
      expect(await stale).toEqual(['origin']);
      expect(await (service as any).getRemoteNames()).toEqual(['origin', 'upstream']);
    });
  });

  describe('warning handler', () => {
    it('routes warnings through registered handler', () => {
      const received: string[] = [];
      service.setWarningHandler(m => received.push(m));
      (service as any).warn('disk on fire');
      expect(received).toEqual(['disk on fire']);
    });

    it('survives a throwing warning handler', () => {
      service.setWarningHandler(() => { throw new Error('handler boom'); });
      // Must not propagate — warn() is called from inside git commands and a
      // throwing handler would otherwise abort the surrounding git call.
      expect(() => (service as any).warn('test')).not.toThrow();
    });

    it('setWarningHandler(null) silences future warnings', async () => {
      let calls = 0;
      service.setWarningHandler(() => { calls++; });
      mockExec(service, async (args) => { throw new GitError('catastrophic', 1, args); });
      await service.lfsLsFiles();
      expect(calls).toBe(1);
      service.setWarningHandler(null);
      await service.lfsLsFiles();
      expect(calls).toBe(1);
    });
  });

  describe('stageFile', () => {
    it('passes -- before the path to prevent flag injection', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });

      await service.stageFile('src/foo.ts');
      expect(calls[0]).toEqual(['add', '--', ':(literal)src/foo.ts']);
    });

    it('stages a file whose name starts with - after -- and as a literal path', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.stageFile('-A');
      expect(calls[0]).toEqual(['add', '--', ':(literal)-A']);
    });

    it('rejects absolute path', async () => {
      await expect(service.stageFile('/etc/passwd')).rejects.toThrow('Unsafe path');
    });

    it('rejects path with parent traversal', async () => {
      await expect(service.stageFile('../outside')).rejects.toThrow('Unsafe path');
    });
  });

  describe('setRemoteUrl', () => {
    it('runs git remote set-url with the given name and url', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.setRemoteUrl('gitlab', 'git@gitlab.com:foo/bar.git');
      expect(calls[0]).toEqual(['remote', 'set-url', 'gitlab', 'git@gitlab.com:foo/bar.git']);
    });

    it('rejects an unsafe url', async () => {
      await expect(service.setRemoteUrl('origin', '--upload-pack=attacker')).rejects.toThrow("must not start with '-'");
      await expect(service.setRemoteUrl('origin', 'ext::sh -c id')).rejects.toThrow('Unsupported remote URL');
    });

    it('rejects a name starting with -', async () => {
      await expect(service.setRemoteUrl('-x', 'https://example.com/r.git')).rejects.toThrow();
    });
  });

  describe('addRemote URL validation', () => {
    it('accepts https URL', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.addRemote('origin', 'https://github.com/foo/bar.git');
      expect(calls[0]).toEqual(['remote', 'add', 'origin', 'https://github.com/foo/bar.git']);
    });

    it('accepts ssh shorthand', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.addRemote('origin', 'git@github.com:foo/bar.git');
      expect(calls[0][3]).toBe('git@github.com:foo/bar.git');
    });

    it('accepts ssh://', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.addRemote('origin', 'ssh://user@host/path/repo.git');
      expect(calls[0][3]).toBe('ssh://user@host/path/repo.git');
    });

    it('rejects URL with newline (control char)', async () => {
      await expect(service.addRemote('origin', 'https://x\nbad')).rejects.toThrow();
    });

    it('rejects the <transport>::<address> remote-helper syntax', async () => {
      // `ext::` runs an arbitrary command when git talks to the remote.
      await expect(service.addRemote('origin', 'ext::sh -c id')).rejects.toThrow('Unsupported remote URL transport');
    });

    it('rejects a scheme:// git would hand to a remote helper', async () => {
      await expect(service.addRemote('origin', 'evil://host/repo')).rejects.toThrow('Unsupported remote URL scheme');
    });

    it('rejects empty URL', async () => {
      await expect(service.addRemote('origin', '')).rejects.toThrow('Invalid remote URL');
    });

    it('rejects URL with control characters', async () => {
      await expect(service.addRemote('origin', 'https://x.com/\x00evil'))
        .rejects.toThrow('control characters');
    });

    it.each([
      'file:///srv/git/repo.git',
      '/srv/git/repo.git',
      '../sibling-repo',
      'C:\\repos\\repo.git',
      'github-work:foo/bar.git',
    ])('accepts a URL form git accepts: %s', async (url) => {
      mockExec(service, async () => '');
      await expect(service.addRemote('origin', url)).resolves.toBeUndefined();
    });

    it('rejects a blank URL', async () => {
      await expect(service.addRemote('origin', '   ')).rejects.toThrow('Invalid remote URL');
    });
  });

  describe('path safety validation', () => {
    it('stageFile rejects empty filePath', async () => {
      await expect(service.stageFile('')).rejects.toThrow('Invalid path');
    });

    it('assertSafePath rejects absolute paths', async () => {
      await expect(service.fileExistsAtRef('HEAD', '/etc/passwd')).rejects.toThrow(/Unsafe path/);
    });

    it('assertSafePath rejects parent-traversal paths', async () => {
      await expect(service.fileExistsAtRef('HEAD', '../../../etc/passwd')).rejects.toThrow(/Unsafe path/);
      await expect(service.fileExistsAtRef('HEAD', 'src/../../../etc')).rejects.toThrow(/Unsafe path/);
    });

    it('assertSafePath rejects empty paths', async () => {
      await expect(service.fileExistsAtRef('HEAD', '')).rejects.toThrow();
    });

    it('assertSafePath accepts normal relative paths', async () => {
      mockExec(service, async () => '');
      await expect(service.fileExistsAtRef('HEAD', 'src/app.ts')).resolves.toBe(true);
    });

    it('assertSafePath accepts paths with dots that are not traversal', async () => {
      mockExec(service, async () => '');
      await expect(service.fileExistsAtRef('HEAD', 'src/file.name.ts')).resolves.toBe(true);
    });
  });

  describe('worktreeAdd argument ordering', () => {
    it('places start-point ref after the path when both branch and newBranch are given', async () => {
      // `git worktree add -b <newBranch> <path> <branch>` creates <newBranch>
      // pointing at <branch> as the start point. The trailing ref must stay
      // after the path or git interprets it as the path.
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.worktreeAdd('/tmp/wt', 'origin/main', 'feature');
      expect(calls[0]).toEqual(['worktree', 'add', '-b', 'feature', '/tmp/wt', 'origin/main']);
    });

    it('omits -b when only branch is given (checkout existing branch)', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      await service.worktreeAdd('/tmp/wt', 'main');
      expect(calls[0]).toEqual(['worktree', 'add', '/tmp/wt', 'main']);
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

describe('GitService.rootPath', () => {
  it('returns the path passed to the constructor', () => {
    const s = new GitService('/some/path');
    expect(s.rootPath).toBe('/some/path');
  });
});

describe('GitService.stashList error handling', () => {
  it('returns [] when stash list fails', async () => {
    const s = new GitService('/tmp');
    mockExec(s, async (args) => { throw new GitError('cannot list', 1, args); });
    expect(await s.stashList()).toEqual([]);
  });
});

describe('GitService.stashRestoreFiles', () => {
  let svc: GitService;
  beforeEach(() => { svc = new GitService('/tmp/repo'); });

  it('runs git restore with the stash source and paths', async () => {
    const exec = vi.spyOn(svc as any, 'exec').mockImplementation(async (...a: unknown[]) => {
      const args = a[0] as string[];
      if (args[0] === 'rev-parse') throw new Error('no untracked snapshot');
      if (args[0] === 'ls-tree') return 'src/a.ts\0src/b.ts\0';
      return '';
    });
    await svc.stashRestoreFiles(0, ['src/a.ts', 'src/b.ts']);
    expect(exec).toHaveBeenCalledWith([
      'restore', '--source=stash@{0}', '--', ':(literal)src/a.ts', ':(literal)src/b.ts',
    ]);
  });

  it('splits a long path list over several ls-tree and restore runs (Windows command-line limit)', async () => {
    const paths = Array.from({ length: 400 }, (_, i) => `src/some/fairly/deep/folder/file-${String(i).padStart(4, '0')}.ts`);
    const restores: string[][] = [];
    const listings: string[][] = [];
    mockExec(svc, async (args) => {
      if (args[0] === 'rev-parse') throw new Error('no untracked snapshot');
      if (args[0] === 'ls-tree') {
        const batch = args.slice(args.indexOf('--') + 1);
        listings.push(batch);
        return batch.join('\0') + '\0';
      }
      if (args[0] === 'restore') restores.push(args.slice(args.indexOf('--') + 1));
      return '';
    });
    await svc.stashRestoreFiles(0, paths);
    expect(listings.length).toBeGreaterThan(1);
    expect(listings.flat()).toEqual(paths);
    expect(restores.length).toBeGreaterThan(1);
    expect(restores.flat()).toEqual(paths.map(p => `:(literal)${p}`));
    for (const batch of restores) expect(batch.join(' ').length).toBeLessThan(10_000);
  });

  it('rejects a negative index', async () => {
    await expect(svc.stashRestoreFiles(-1, ['a.ts'])).rejects.toThrow('Invalid stash index');
  });

  it('rejects a non-integer index', async () => {
    await expect(svc.stashRestoreFiles(1.5, ['a.ts'])).rejects.toThrow('Invalid stash index');
  });

  it('rejects an empty paths array', async () => {
    await expect(svc.stashRestoreFiles(0, [])).rejects.toThrow('No paths');
  });

  it('rejects an unsafe path', async () => {
    await expect(svc.stashRestoreFiles(0, ['../escape'])).rejects.toThrow('Unsafe path');
  });
});

describe('GitService.continueOperation', () => {
  it('marks a long list of conflicted files resolved in several adds (Windows command-line limit)', async () => {
    const svc = new GitService('/tmp/repo');
    const files = Array.from({ length: 400 }, (_, i) => `src/some/fairly/deep/folder/file-${String(i).padStart(4, '0')}.ts`);
    const adds: string[][] = [];
    mockExec(svc, async (args) => {
      if (args[0] === 'diff') return files.join('\0') + '\0';
      if (args[0] === 'add') adds.push(args.slice(args.indexOf('--') + 1));
      if (args[0] === 'cat-file') return 'MERGE_HEAD missing\nCHERRY_PICK_HEAD missing\nREVERT_HEAD missing\n';
      return '';
    });
    await svc.continueOperation();
    expect(adds.length).toBeGreaterThan(1);
    expect(adds.flat()).toEqual(files.map(f => `:(literal)${f}`));
  });
});

describe('GitService.shortHash', () => {
  const full = '0123456789abcdef0123456789abcdef01234567';

  it("asks git for this hash's own abbreviation, which may be longer than usual", async () => {
    const svc = new GitService('/tmp/repo');
    const calls: string[][] = [];
    mockExec(svc, async (args) => { calls.push(args); return '0123456789\n'; });
    expect(await svc.shortHash(full)).toBe('0123456789');
    expect(calls).toEqual([['rev-parse', '--short', full]]);
  });

  it("falls back to 7 when git can't abbreviate it", async () => {
    const svc = new GitService('/tmp/repo');
    mockExec(svc, async (args) => { throw new GitError('fatal: Needed a single revision', 128, args); });
    expect(await svc.shortHash(full)).toBe('0123456');
  });

  it('never hands git a value that is not a hash', async () => {
    const svc = new GitService('/tmp/repo');
    let calls = 0;
    mockExec(svc, async () => { calls++; return ''; });
    expect(await svc.shortHash('--output=x')).toBe('--outpu');
    expect(calls).toBe(0);
  });
});

