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
        if (!args.includes('fetch')) return '';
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
        if (!args.includes('fetch')) return '';
        attempts++;
        throw new GitError('Authentication failed', 128, args);
      });
      service.setAuthRetryHandler(async () => true);
      service.setAuthRetryHandler(null);
      await expect(service.fetch('origin')).rejects.toThrow();
      expect(attempts).toBe(1);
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
      await expect(service.setRemoteUrl('origin', 'ext::sh -c id')).rejects.toThrow('Unsupported remote URL');
    });
  });

  describe('addRemote URL validation', () => {
    it('accepts every URL form git accepts', async () => {
      const calls: string[][] = [];
      mockExec(service, async (args) => { calls.push(args); return ''; });
      const urls = [
        'https://github.com/foo/bar.git', 'git@github.com:foo/bar.git', 'ssh://user@host/path/repo.git',
        'file:///srv/git/repo.git', '/srv/git/repo.git', '../sibling-repo', 'C:\\repos\\repo.git', 'github-work:foo/bar.git',
      ];
      for (const url of urls) await service.addRemote('origin', url);
      expect(calls).toEqual(urls.map(url => ['remote', 'add', 'origin', url]));
    });

    it('rejects an empty URL, control characters, and what git hands to a remote helper', async () => {
      const rejected: Record<string, string> = {
        '': 'Invalid remote URL',
        '   ': 'Invalid remote URL',
        '-x': 'Invalid remote URL',
        'https://x\nbad': 'Invalid remote URL',
        'https://x.com/\x00evil': 'Invalid remote URL',
        // `ext::` runs an arbitrary command when git talks to the remote.
        'ext::sh -c id': 'Unsupported remote URL: ext::',
        'evil://host/repo': 'Unsupported remote URL: evil://',
      };
      for (const [url, error] of Object.entries(rejected)) {
        await expect(service.addRemote('origin', url), JSON.stringify(url)).rejects.toThrow(error);
      }
    });
  });
});
