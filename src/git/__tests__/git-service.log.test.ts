import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GitService, GitError } from '../git-service';
import { mockExec, seedRemoteNames } from './git-service.helpers';

describe('GitService.log', () => {
  let service: GitService;

  beforeEach(() => {
    service = new GitService('/tmp/test-repo');
  });

  describe('log remoteFilter', () => {
    let calls: string[][];

    beforeEach(() => {
      calls = [];
      seedRemoteNames(service, []);
      mockExec(service, async (args) => { calls.push(args); return ''; });
    });

    it('uses all globs by default', async () => {
      await service.log({}).catch(() => {});
      const logCall = calls.find(c => c[0] === 'log' && !c.includes('--no-walk'));
      expect(logCall).toContain('--glob=refs/heads');
      expect(logCall).toContain('--glob=refs/remotes');
      expect(logCall).toContain('--glob=refs/tags');
    });

    it('omits remotes and tags when remoteFilter is ["local"]', async () => {
      await service.log({ remoteFilter: ['local'] }).catch(() => {});
      const logCall = calls.find(c => c[0] === 'log' && !c.includes('--no-walk'));
      expect(logCall).toContain('--glob=refs/heads');
      expect(logCall).not.toContain('--glob=refs/remotes');
      expect(logCall).not.toContain('--glob=refs/tags');
    });

    it('scopes to specific remote and omits tags when remoteFilter is ["origin"]', async () => {
      await service.log({ remoteFilter: ['origin'] }).catch(() => {});
      const logCall = calls.find(c => c[0] === 'log' && !c.includes('--no-walk'));
      expect(logCall).not.toContain('--glob=refs/heads');
      expect(logCall).toContain('--glob=refs/remotes/origin');
      expect(logCall).not.toContain('--glob=refs/remotes'); // bare --glob=refs/remotes means "all remotes"
      expect(logCall).not.toContain('--glob=refs/tags');
    });

    it('combines local and specific remote and omits tags when remoteFilter is ["local", "origin"]', async () => {
      await service.log({ remoteFilter: ['local', 'origin'] }).catch(() => {});
      const logCall = calls.find(c => c[0] === 'log' && !c.includes('--no-walk'));
      expect(logCall).toContain('--glob=refs/heads');
      expect(logCall).toContain('--glob=refs/remotes/origin');
      expect(logCall).not.toContain('--glob=refs/remotes'); // bare --glob=refs/remotes means "all remotes"
      expect(logCall).not.toContain('--glob=refs/tags');
    });
  });

  describe('log branches filter', () => {
    let calls: string[][];

    beforeEach(() => {
      calls = [];
      seedRemoteNames(service, []);
      mockExec(service, async (args) => { calls.push(args); return ''; });
    });

    it('passes branch names directly and omits glob args when branches is provided', async () => {
      await service.log({ branches: ['main', 'develop'] }).catch(() => {});
      const logCall = calls.find(c => c[0] === 'log' && !c.includes('--no-walk'));
      expect(logCall).toContain('main');
      expect(logCall).toContain('develop');
      expect(logCall).not.toContain('--glob=refs/heads');
      expect(logCall).not.toContain('--glob=refs/remotes');
      expect(logCall).not.toContain('--glob=refs/tags');
    });

    it('passes remote branch ref correctly', async () => {
      await service.log({ branches: ['origin/main'] }).catch(() => {});
      const logCall = calls.find(c => c[0] === 'log' && !c.includes('--no-walk'));
      expect(logCall).toContain('origin/main');
      expect(logCall).not.toContain('--glob=refs/heads');
    });

    it('falls back to default globs when branches is empty array', async () => {
      await service.log({ branches: [] }).catch(() => {});
      const logCall = calls.find(c => c[0] === 'log' && !c.includes('--no-walk'));
      expect(logCall).toContain('--glob=refs/heads');
      expect(logCall).toContain('--glob=refs/remotes');
      expect(logCall).toContain('--glob=refs/tags');
    });

    it('rejects branch name starting with -', async () => {
      await expect(service.log({ branches: ['-bad'] })).rejects.toThrow("must not start with '-'");
    });
  });

  describe('log() uncommitted node injection', () => {
    const logLine = '\x01\x02\x03abc123\x00abc\x00Author\x00a@a.com\x002024-01-01T00:00:00Z\x00Author\x00a@a.com\x002024-01-01T00:00:00Z\x00feat: initial\x00\x00\x00\n';

    it('prepends UNCOMMITTED commit when porcelain has output', async () => {
      mockExec(service, async (args) => {
        if (args.includes('--porcelain') && !args.includes('diff')) return ' M src/foo.ts\0?? new.ts\0';
        if (args.includes('log') && !args.includes('--no-walk')) return logLine;
        if (args.includes('remote')) return '';
        if (args.includes('stash')) return '';
        return '';
      });

      const commits = await service.log();
      expect(commits[0].hash).toBe('UNCOMMITTED');
      expect(commits[0].refs).toEqual([]);
      expect(commits[0].parents).toEqual([]);
      expect(commits[0].subject).toBe('Uncommitted changes (2)');
    });

    it('does NOT prepend UNCOMMITTED when working tree is clean', async () => {
      mockExec(service, async (args) => {
        if (args.includes('--porcelain') && !args.includes('diff')) return '';
        if (args.includes('log') && !args.includes('--no-walk')) return logLine;
        if (args.includes('remote')) return '';
        if (args.includes('stash')) return '';
        return '';
      });

      const commits = await service.log();
      expect(commits[0]?.hash).not.toBe('UNCOMMITTED');
    });
  });
});

describe('GitService.log() with stashes', () => {
  let service: GitService;
  beforeEach(() => {
    service = new GitService('/tmp/repo');
    // bypass getRemoteNames network — set cache directly
    seedRemoteNames(service, []);
  });

  // Build a single log record using the GitService format separators.
  function logRecord(
    hash: string, abbr: string, subject: string, parents: string,
  ): string {
    const F = '\x00';
    return `\x01\x02\x03${hash}${F}${abbr}${F}A${F}a@x.com${F}2024-01-01${F}A${F}a@x.com${F}2024-01-01${F}${subject}${F}${parents}${F}${F}`;
  }

  // Stash list format: %gd %x00 %gs %x00 %aI %x00 %P %x00 %H
  function stashRecord(idx: number, message: string, parent: string, hash: string): string {
    return `stash@{${idx}}\x00${message}\x002024-01-01\x00${parent}\x00${hash}`;
  }

  it('inserts stash commit after its parent when parent is in the visible scope', async () => {
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      if (args[0] === 'log' && !args.includes('--no-walk')) {
        // Main log: 2 commits
        return logRecord('p1', 'p1', 'parent', '') + logRecord('c1', 'c1', 'child', 'p1');
      }
      if (args[0] === 'stash' && args[1] === 'list') {
        return stashRecord(0, 'WIP', 'p1', 'sHash');
      }
      if (args[0] === 'log' && args.includes('--no-walk')) {
        return logRecord('sHash', 'sHash', 'wip', 'p1');
      }
      if (args[0] === 'status') return '';
      return '';
    });

    const commits = await service.log();
    // Stash inserted alongside p1's index
    expect(commits.some(c => c.hash === 'sHash')).toBe(true);
    const stash = commits.find(c => c.hash === 'sHash')!;
    expect(stash.refs[0]).toEqual({ type: 'stash', name: 'stash@{0}' });
    expect(stash.subject).toBe('WIP');
  });

  it('puts stash@{0} above older stashes on the same base', async () => {
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) return logRecord('p1', 'p1', 'parent', '');
      if (args[0] === 'stash' && args[1] === 'list') {
        return [stashRecord(0, 'newer', 'p1', 's0'), stashRecord(1, 'older', 'p1', 's1')].join('\n');
      }
      // `log --no-walk` lists the stash commits newest first.
      if (args[0] === 'log') return logRecord('s0', 's0', 'newer', 'p1') + logRecord('s1', 's1', 'older', 'p1');
      return '';
    });
    expect((await service.log()).map(c => c.hash)).toEqual(['s0', 's1', 'p1']);
  });

  it('leaves out a stash commit with no stash list entry rather than guessing its index', async () => {
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) return logRecord('p1', 'p1', 'parent', '');
      if (args[0] === 'stash' && args[1] === 'list') return stashRecord(3, 'listed', 'p1', 's3');
      if (args[0] === 'log') return logRecord('sX', 'sX', 'gone', 'p1') + logRecord('s3', 's3', 'listed', 'p1');
      return '';
    });
    const commits = await service.log();
    expect(commits.map(c => c.hash)).toEqual(['s3', 'p1']);
    expect(commits[0].refs[0]).toEqual({ type: 'stash', name: 'stash@{3}' });
  });

  it('reads the stash commits while the main log runs, not after it', async () => {
    let releaseMain!: (raw: string) => void;
    let stashLogStarted = false;
    mockExec(service, async (args) => {
      if (args[0] === 'log' && args.includes('--no-walk')) {
        stashLogStarted = true;
        return logRecord('sHash', 'sHash', 'wip', 'p1');
      }
      if (args[0] === 'log') return new Promise<string>(r => { releaseMain = r; });
      if (args[0] === 'stash' && args[1] === 'list') return stashRecord(0, 'WIP', 'p1', 'sHash');
      return '';
    });

    const pending = service.log();
    await vi.waitFor(() => expect(releaseMain).toBeDefined());
    await vi.waitFor(() => expect(stashLogStarted).toBe(true));
    releaseMain(logRecord('p1', 'p1', 'parent', ''));
    expect((await pending).map(c => c.hash)).toEqual(['sHash', 'p1']);
  });

  it('hides a stash whose base is not in the loaded window (no filter active)', async () => {
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) {
        // Only c1 visible; the stash's base commit is not in the window
        return logRecord('c1', 'c1', 'only', '');
      }
      if (args[0] === 'stash' && args[1] === 'list') {
        return stashRecord(0, 'WIP', 'outside', 'sHash');
      }
      if (args[0] === 'log' && args.includes('--no-walk')) {
        return logRecord('sHash', 'sHash', 'wip', 'outside');
      }
      if (args[0] === 'status') return '';
      return '';
    });

    const commits = await service.log();
    // Stash is hidden until its base is loaded (rather than orphaned at the top)
    expect(commits.some(c => c.hash === 'sHash')).toBe(false);
  });

  it('drops a stash whose parent is out of scope when branches filter is active', async () => {
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) {
        return logRecord('c1', 'c1', 'only', '');
      }
      if (args[0] === 'stash' && args[1] === 'list') {
        return stashRecord(0, 'WIP', 'outside', 'sHash');
      }
      if (args[0] === 'log' && args.includes('--no-walk')) {
        return logRecord('sHash', 'sHash', 'wip', 'outside');
      }
      if (args[0] === 'status') return '';
      return '';
    });

    const commits = await service.log({ branches: ['main'] });
    expect(commits.some(c => c.hash === 'sHash')).toBe(false);
  });

  it('warns and continues when the stash log exec fails', async () => {
    const warn = vi.fn();
    service.setWarningHandler(warn);
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) {
        return logRecord('c1', 'c1', 'only', '');
      }
      if (args[0] === 'stash' && args[1] === 'list') {
        return stashRecord(0, 'WIP', 'p1', 'sHash');
      }
      if (args[0] === 'log' && args.includes('--no-walk')) {
        throw new GitError('stash log boom', 128, args);
      }
      if (args[0] === 'status') return '';
      return '';
    });
    const commits = await service.log();
    // Commits still returned; stash skipped
    expect(commits.some(c => c.hash === 'c1')).toBe(true);
    expect(warn).toHaveBeenCalled();
  });
});

describe('GitService.log() uncommitted porcelain branches', () => {
  let service: GitService;
  beforeEach(() => {
    service = new GitService('/tmp/repo');
    seedRemoteNames(service, []);
  });

  function record() {
    const F = '\x00';
    return `\x01\x02\x03c1${F}c1${F}A${F}a@x.com${F}2024-01-01${F}A${F}a@x.com${F}2024-01-01${F}only${F}${F}${F}`;
  }

  it('prepends an UNCOMMITTED entry when porcelain shows staged and unstaged changes', async () => {
    mockExec(service, async (args) => {
      if (args[0] === 'log') return record();
      if (args[0] === 'stash') return '';
      if (args[0] === 'status') {
        return 'M  staged.ts\0 M unstaged.ts\0?? untracked.ts\0';
      }
      return '';
    });
    const commits = await service.log();
    expect(commits[0].hash).toBe('UNCOMMITTED');
    expect(commits[0].subject).toContain('3');
    const body = commits[0].uncommitted!;
    expect(body.staged).toBe(1);
    expect(body.unstaged).toBe(2); // 1 unstaged + 1 untracked
  });

  it('warns when porcelain exec fails (and still returns commits)', async () => {
    const warn = vi.fn();
    service.setWarningHandler(warn);
    mockExec(service, async (args) => {
      if (args[0] === 'log') return record();
      if (args[0] === 'stash') return '';
      if (args[0] === 'status') throw new GitError('porcelain boom', 1, args);
      return '';
    });
    const commits = await service.log();
    expect(commits.some(c => c.hash === 'c1')).toBe(true);
    expect(warn).toHaveBeenCalled();
  });
});

describe('GitService.log() arg construction', () => {
  let service: GitService;
  beforeEach(() => {
    service = new GitService('/tmp/repo');
    seedRemoteNames(service, []);
  });

  it('uses --topo-order when sortOrder=topological', async () => {
    let captured: string[] = [];
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) { captured = args; return ''; }
      return '';
    });
    await service.log({ sortOrder: 'topological' });
    expect(captured).toContain('--topo-order');
  });

  it('uses --date-order when sortOrder=date', async () => {
    let captured: string[] = [];
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) { captured = args; return ''; }
      return '';
    });
    await service.log({ sortOrder: 'date' });
    expect(captured).toContain('--date-order');
  });

  it('uses --author-date-order when sortOrder=author-date', async () => {
    let captured: string[] = [];
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) { captured = args; return ''; }
      return '';
    });
    await service.log({ sortOrder: 'author-date' });
    expect(captured).toContain('--author-date-order');
  });

  it('uses --topo-order by default', async () => {
    let captured: string[] = [];
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) { captured = args; return ''; }
      return '';
    });
    await service.log();
    expect(captured).toContain('--topo-order');
  });

  it('passes --max-count when limit option is provided', async () => {
    let captured: string[] = [];
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) { captured = args; return ''; }
      return '';
    });
    await service.log({ limit: 100 });
    expect(captured).toContain('--max-count=100');
  });

  it('passes --skip when skip option is provided', async () => {
    let captured: string[] = [];
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) { captured = args; return ''; }
      return '';
    });
    await service.log({ skip: 50 });
    expect(captured).toContain('--skip=50');
  });

  it('passes branch positional arg when options.branch is set', async () => {
    let captured: string[] = [];
    mockExec(service, async (args) => {
      if (args[0] === 'log' && !args.includes('--no-walk')) { captured = args; return ''; }
      return '';
    });
    await service.log({ branch: 'feature/x' });
    expect(captured).toContain('feature/x');
  });

  it('rejects an unsafe branch in options.branches', async () => {
    mockExec(service, async () => '');
    await expect(service.log({ branches: ['--injected'] })).rejects.toThrow();
  });
});
