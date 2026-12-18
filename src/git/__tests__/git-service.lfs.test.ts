import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GitService, GitError } from '../git-service';
import { LFS_LOCKS_RETRY_MS } from '../git-lfs';
import { mockExec } from './git-service.helpers';

const LOCKS_JSON = JSON.stringify([{ id: '1', path: 'logo.png', owner: { name: 'alice' } }]);

describe('GitService.LFS', () => {
  let service: GitService;
  beforeEach(() => { service = new GitService('/tmp/repo'); });

  it('lfsLsFiles returns parsed entries on success', async () => {
    mockExec(service, async () => '7fa22a8f5f * banner.png\n5f70bf18a0 - data.bin\n');
    const result = await service.lfsLsFiles();
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ oid: '7fa22a8f5f', path: 'banner.png' });
  });

  it('lfsLsFiles returns [] without a warning when git-lfs is not installed', async () => {
    const warn = vi.fn();
    service.setWarningHandler(warn);
    // What git prints, with exit 1, for a subcommand it doesn't have.
    mockExec(service, async (args) => { throw new GitError("git: 'lfs' is not a git command. See 'git --help'.", 1, args); });
    expect(await service.lfsLsFiles()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('lfsLsFiles returns [] without a warning when git itself fails to start (exitCode null)', async () => {
    const warn = vi.fn();
    service.setWarningHandler(warn);
    mockExec(service, async (args) => { throw new GitError('spawn git ENOENT', null, args); });
    expect(await service.lfsLsFiles()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('lfsLsFiles swallows expected configuration errors silently', async () => {
    const warn = vi.fn();
    service.setWarningHandler(warn);
    mockExec(service, async (args) => {
      throw new GitError('missing protocol: unsupported file:// remote', 2, args);
    });
    expect(await service.lfsLsFiles()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('lfsLsFiles warns on unexpected failures', async () => {
    const warn = vi.fn();
    service.setWarningHandler(warn);
    mockExec(service, async (args) => { throw new GitError('catastrophic boom', 1, args); });
    expect(await service.lfsLsFiles()).toEqual([]);
    expect(warn).toHaveBeenCalled();
  });

  it('lfsLock posts the file via git lfs lock with -- separator', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => { calls.push(args); return 'locked'; });
    await service.lfsLock('assets/big.bin');
    expect(calls[0]).toEqual(['lfs', 'lock', '--', 'assets/big.bin']);
  });

  it('lfsUnlock posts the file via git lfs unlock with -- separator', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => { calls.push(args); return ''; });
    await service.lfsUnlock('a.bin');
    expect(calls[0]).toEqual(['lfs', 'unlock', '--', 'a.bin']);
  });

  it('lfsUnlock prepends --force before the -- separator when force=true', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => { calls.push(args); return ''; });
    await service.lfsUnlock('a.bin', true);
    expect(calls[0]).toEqual(['lfs', 'unlock', '--force', '--', 'a.bin']);
  });

  it('lfsLock rejects an option-like file name', async () => {
    await expect(service.lfsLock('-evil')).rejects.toThrow();
  });

  it('lfsUnlock rejects an option-like file name', async () => {
    await expect(service.lfsUnlock('-evil')).rejects.toThrow();
  });

  it('lfsLocks asks for the JSON form and parses it', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => { calls.push(args); return LOCKS_JSON; });
    const result = await service.lfsLocks();
    expect(calls).toEqual([['lfs', 'locks', '--json']]);
    expect(result).toEqual([{ path: 'logo.png', owner: 'alice', id: '1' }]);
  });

  it('lfsLocks returns [] when git-lfs not installed', async () => {
    mockExec(service, async (args) => { throw new GitError('spawn failed', null, args); });
    expect(await service.lfsLocks()).toEqual([]);
  });

  it('lfsLocks never warns, whatever the failure (background data, issue #70)', async () => {
    const warn = vi.fn();
    service.setWarningHandler(warn);
    const failures = [
      "git: 'lfs' is not a git command. See 'git --help'.",
      'lfs.url not configured',
      'Error while retrieving locks: Not Implemented: http://host/repo.git/info/lfs/locks',
      'unexpected error condition',
    ];
    for (const msg of failures) {
      service.resetLfsLocksBackoff();
      mockExec(service, async (args) => { throw new GitError(msg, 1, args); });
      expect(await service.lfsLocks()).toEqual([]);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  describe('lfsLocks backoff after a failure', () => {
    afterEach(() => { vi.useRealTimers(); });

    function failingThenOk() {
      const calls: string[][] = [];
      let fail = true;
      mockExec(service, async (args) => {
        calls.push(args);
        if (args[1] === 'locks' && fail) { throw new GitError('Not Implemented', 2, args); }
        return args[1] === 'locks' ? LOCKS_JSON : '';
      });
      return { calls, succeedFromNowOn: () => { fail = false; } };
    }

    const lockCalls = (calls: string[][]) => calls.filter(a => a[1] === 'locks').length;

    it('skips the server on later calls instead of asking on every selection', async () => {
      const { calls } = failingThenOk();
      await service.lfsLocks();
      await service.lfsLocks();
      await service.lfsLocks();
      expect(lockCalls(calls)).toBe(1);
    });

    it('asks again once the retry window has passed', async () => {
      vi.useFakeTimers();
      const { calls, succeedFromNowOn } = failingThenOk();
      await service.lfsLocks();
      succeedFromNowOn();

      vi.advanceTimersByTime(LFS_LOCKS_RETRY_MS - 1000);
      expect(await service.lfsLocks()).toEqual([]);
      expect(lockCalls(calls)).toBe(1);

      vi.advanceTimersByTime(2000);
      expect(await service.lfsLocks()).toEqual([{ path: 'logo.png', owner: 'alice', id: '1' }]);
      expect(lockCalls(calls)).toBe(2);
    });

    it('resetLfsLocksBackoff makes the next call ask the server again', async () => {
      const { calls, succeedFromNowOn } = failingThenOk();
      await service.lfsLocks();
      succeedFromNowOn();
      service.resetLfsLocksBackoff();
      expect(await service.lfsLocks()).toHaveLength(1);
      expect(lockCalls(calls)).toBe(2);
    });

    it('a successful lfsLock / lfsUnlock clears the backoff', async () => {
      for (const op of [() => service.lfsLock('a.bin'), () => service.lfsUnlock('a.bin')]) {
        const { calls, succeedFromNowOn } = failingThenOk();
        await service.lfsLocks();
        succeedFromNowOn();
        await op();
        await service.lfsLocks();
        expect(lockCalls(calls)).toBe(2);
      }
    });
  });

  it('lfsLsFiles recognises additional expected error patterns', async () => {
    const warn = vi.fn();
    service.setWarningHandler(warn);
    const expected = [
      'standalone transfer agent required',
      'no such remote',
      "'origin' does not appear to be a git repository",
      'this operation requires existing locks',
      "git: 'lfs' is not a git command. See 'git --help'.",
      'not a git repository',
    ];
    for (const msg of expected) {
      warn.mockClear();
      mockExec(service, async (args) => { throw new GitError(msg, 1, args); });
      await service.lfsLsFiles();
      expect(warn).not.toHaveBeenCalled();
    }
  });
});
