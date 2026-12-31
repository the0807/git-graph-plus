import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GitService, GitError } from '../git-service';
import { mockExec, seedRemoteNames } from './git-service.helpers';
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

  it('deleteRemoteTag fails when the remote has no such tag, unless that is fine', async () => {
    let stderr = "error: unable to delete 'v1.0': remote ref does not exist";
    mockExec(service, async (args) => { throw new GitError(stderr, 1, args); });
    await expect(service.deleteRemoteTag('v1.0', 'origin')).rejects.toThrow('does not exist');
    await expect(service.deleteRemoteTag('v1.0', 'origin', { missingOk: true })).resolves.toBeUndefined();
    stderr = 'fatal: Authentication failed';
    await expect(service.deleteRemoteTag('v1.0', 'origin', { missingOk: true })).rejects.toThrow('Authentication failed');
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

    it('publishes the renamed branch, keeping its upstream, when the upstream ref name differs', async () => {
      // `git branch -m old new` keeps branch.new.merge = refs/heads/old, so a
      // bare `git push` fails with "The upstream branch of your current branch
      // does not match". The renamed branch must be published under its new
      // name; the upstream stays, as it may be of another name on purpose.
      (service as any).branches = async () => [
        { name: 'feature-renamed', current: true, upstream: 'origin/feature', ahead: 1, behind: 0, hash: 'abc' },
      ];
      upstreamRef = 'origin\0refs/heads/feature';
      await service.pushCurrentBranch({ force: 'with-lease' });
      expect(pushCalls()).toHaveLength(1);
      expect(pushCalls()[0]).toEqual(['push', '--force-with-lease', '--force-if-includes', 'origin', 'refs/heads/feature-renamed']);
    });

    it('uses the remote name from git when it contains a slash', async () => {
      (service as any).branches = async () => [
        { name: 'renamed', current: true, upstream: 'team/fork/feature', ahead: 1, behind: 0, hash: 'abc' },
      ];
      upstreamRef = 'team/fork\0refs/heads/feature';
      await service.pushCurrentBranch();
      expect(pushCalls()[0]).toEqual(['push', 'team/fork', 'refs/heads/renamed']);
    });

    it('treats push.default=simple like unset', async () => {
      (service as any).branches = async () => [
        { name: 'renamed', current: true, upstream: 'origin/feature', ahead: 1, behind: 0, hash: 'abc' },
      ];
      pushDefault = 'simple';
      upstreamRef = 'origin\0refs/heads/feature';
      await service.pushCurrentBranch();
      expect(pushCalls()[0]).toEqual(['push', 'origin', 'refs/heads/renamed']);
    });

    it('sets the upstream of a renamed branch whose old one is gone', async () => {
      (service as any).branches = async () => [
        { name: 'renamed', current: true, upstream: 'origin/feature', upstreamGone: true, ahead: 0, behind: 0, hash: 'abc' },
      ];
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

    it('pushes to the default remote when the upstream is a local branch, and keeps that upstream', async () => {
      seedRemoteNames(service, ['origin']);
      (service as any).branches = async () => [
        { name: 'topic', current: true, upstream: 'main', upstreamIsLocal: true, ahead: 1, behind: 0, hash: 'abc' },
      ];
      upstreamRef = '.\0refs/heads/main';
      await service.pushCurrentBranch();
      expect(pushCalls()).toEqual([['push', 'origin', 'refs/heads/topic']]);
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
});
