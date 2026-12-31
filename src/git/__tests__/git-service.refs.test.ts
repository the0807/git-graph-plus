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

    it("asks for the status once for the graph's row and the list of files", async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => {
        calls.push(args);
        await new Promise(r => setTimeout(r, 5));
        return ' M a.txt\0';
      });
      const [row, changes] = await Promise.all([service.uncommittedRow(), service.uncommittedChanges()]);
      expect([row?.uncommitted?.total, changes.unstaged]).toEqual([1, 1]);
      expect(calls).toHaveLength(1);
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
      const first = await service['refs'].getRemoteNames();
      const second = await service['refs'].getRemoteNames();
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
        service['refs'].getRemoteNames(),
        service['refs'].getRemoteNames(),
        service['refs'].getRemoteNames(),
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
      expect(await sidebar['refs'].getRemoteNames()).toEqual(['origin']);

      await panel.addRemote('upstream', 'https://example.com/u.git');

      expect(await sidebar['refs'].getRemoteNames()).toEqual(['origin', 'upstream']);
    });

    it('reads the list again after a remote is removed', async () => {
      let remotes = 'origin\nfork\n';
      mockExec(service, async (args) => {
        if (args[0] === 'remote' && args[1] === 'remove') { remotes = 'origin\n'; return ''; }
        return args[0] === 'remote' ? remotes : '';
      });
      expect(await service['refs'].getRemoteNames()).toEqual(['origin', 'fork']);
      await service.removeRemote('fork');
      expect(await service['refs'].getRemoteNames()).toEqual(['origin']);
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
      const stale = service['refs'].getRemoteNames();
      await service.addRemote('upstream', 'https://example.com/u.git');
      release('origin\n');
      expect(await stale).toEqual(['origin']);
      expect(await service['refs'].getRemoteNames()).toEqual(['origin', 'upstream']);
    });
  });
});

describe('GitService.stashList error handling', () => {
  it('returns [] when stash list fails', async () => {
    const s = new GitService('/tmp');
    mockExec(s, async (args) => { throw new GitError('cannot list', 1, args); });
    expect(await s.stashList()).toEqual([]);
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
