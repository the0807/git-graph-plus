import { describe, it, expect, beforeEach } from 'vitest';
import { GitService } from '../git-service';
import { mockExec, seedRemoteNames } from './git-service.helpers';

const HASH = 'abcdef1234567890abcdef1234567890abcdef12';

// Mirrors the log format's field layout: record sentinel + NUL-separated
// fields (hash, short, author, author email, author date, committer,
// committer email, committer date, subject, parents, refs, body).
function record(over: Partial<Record<string, string>> = {}): string {
  const f = {
    hash: HASH,
    short: HASH.slice(0, 7),
    an: 'Ann',
    ae: 'ann@example.com',
    ad: '2024-01-02T03:04:05+00:00',
    cn: 'Committer',
    ce: 'c@example.com',
    cd: '2024-01-02T03:04:05+00:00',
    subject: 'pinned commit',
    parents: '1111111111111111111111111111111111111111',
    refs: '',
    body: '',
    ...over,
  };
  return '\x01\x02\x03' + [f.hash, f.short, f.an, f.ae, f.ad, f.cn, f.ce, f.cd, f.subject, f.parents, f.refs, f.body].join('\x00');
}

describe('GitService.logPinnedCommit', () => {
  let service: GitService;
  let calls: string[][];
  const lastLog = () => calls.filter(c => c[0] === 'log').at(-1);

  beforeEach(() => {
    service = new GitService('/tmp/test-repo');
    calls = [];
    seedRemoteNames(service, []);
  });

  it('rejects a hash starting with "-" (option injection)', async () => {
    mockExec(service, async (args) => { calls.push(args); return ''; });
    await expect(service.logPinnedCommit('-evil', 10)).rejects.toThrow("must not start with '-'");
    expect(calls).toEqual([]);
  });

  it('rejects a non-hex hash', async () => {
    mockExec(service, async (args) => { calls.push(args); return ''; });
    await expect(service.logPinnedCommit('not-a-sha', 10)).rejects.toThrow('Invalid commit hash');
    expect(calls).toEqual([]);
  });

  it('rejects an empty hash', async () => {
    mockExec(service, async (args) => { calls.push(args); return ''; });
    await expect(service.logPinnedCommit('', 10)).rejects.toThrow('Invalid ref');
    expect(calls).toEqual([]);
  });

  it('walks from the hash as the sole start point with --max-count and no globs/--all', async () => {
    mockExec(service, async (args) => { calls.push(args); return ''; });

    await service.logPinnedCommit(HASH, 25);

    const logCall = calls.find(c => c[0] === 'log')!;
    expect(logCall).toBeDefined();
    expect(logCall).toContain(HASH);
    expect(logCall).toContain('--max-count=25');
    expect(logCall).not.toContain('--all');
    expect(logCall).not.toContain('--no-walk');
    expect(logCall.some(a => a.startsWith('--glob='))).toBe(false);
    // Apart from the format/max-count options, the hash is the only revision.
    const revs = logCall.filter(a =>
      a !== 'log' && a !== '--' && !a.startsWith('--format=') && a !== '--decorate=full' && !a.startsWith('--max-count=') && !a.endsWith('-order'));
    expect(revs).toEqual([HASH]);
    // A file named like the hash can't make git read it as a path.
    expect(logCall.at(-1)).toBe('--');
  });

  it('uses the same --format string as log()', async () => {
    mockExec(service, async (args) => { calls.push(args); return ''; });

    await service.log({ branches: ['main'] });
    const normalFormat = calls.find(c => c[0] === 'log' && !c.includes('--no-walk'))!
      .find(a => a.startsWith('--format='));

    calls = [];
    await service.logPinnedCommit(HASH, 5);
    const pinnedFormat = calls.find(c => c[0] === 'log')!.find(a => a.startsWith('--format='));

    expect(normalFormat).toBeDefined();
    expect(pinnedFormat).toBe(normalFormat);
  });

  it('parses the pinned log output into commits', async () => {
    mockExec(service, async (args) => {
      calls.push(args);
      return record({ refs: 'HEAD -> main' });
    });

    const commits = await service.logPinnedCommit(HASH, 5);

    expect(commits).toHaveLength(1);
    expect(commits[0].hash).toBe(HASH);
    expect(commits[0].abbreviatedHash).toBe(HASH.slice(0, 7));
    expect(commits[0].subject).toBe('pinned commit');
    expect(commits[0].parents).toEqual(['1111111111111111111111111111111111111111']);
    expect(commits[0].refs).toEqual([{ type: 'head', name: 'main' }]);
  });

  it('returns an empty result when git produces no output', async () => {
    mockExec(service, async () => '');
    await expect(service.logPinnedCommit(HASH, 5)).resolves.toEqual([]);
  });

  it('applies the same sort order flag as log()', async () => {
    mockExec(service, async (args) => { calls.push(args); return ''; });

    await service.logPinnedCommit(HASH, 5);
    expect(lastLog()).toContain('--topo-order');

    await service.logPinnedCommit(HASH, 5, { sortOrder: 'author-date' });
    expect(lastLog()).toContain('--author-date-order');

    await service.logPinnedCommit(HASH, 5, { sortOrder: 'topological' });
    expect(lastLog()).toContain('--topo-order');

    await service.logPinnedCommit(HASH, 5, { sortOrder: 'date' });
    expect(lastLog()).toContain('--date-order');
  });

  it('log() and logPinnedCommit() never include %G? in --format', async () => {
    mockExec(service, async (args) => { calls.push(args); return ''; });

    await service.log({ branches: ['main'] });
    const normalFormat = lastLog()!.find(a => a.startsWith('--format='));

    await service.logPinnedCommit(HASH, 5);
    const pinnedFormat = lastLog()!.find(a => a.startsWith('--format='));

    expect(pinnedFormat).toBe(normalFormat);
    expect(normalFormat).not.toContain('%G?');
  });

  it('inserts stash rows whose base commit is in the pinned slice', async () => {
    const BASE = '1111111111111111111111111111111111111111';
    const STASH = '2222222222222222222222222222222222222222';
    const OTHER = '3333333333333333333333333333333333333333';
    mockExec(service, async (args) => {
      if (args[0] === 'stash' && args[1] === 'list') {
        return `stash@{0}\x00WIP on main\x002024-01-01\x00${BASE}\x00${STASH}\n`
          + `stash@{1}\x00old\x002024-01-01\x00${OTHER}\x00${OTHER.replace(/3/g, '4')}`;
      }
      if (args[0] === 'log' && args.includes('--no-walk')) {
        return record({ hash: STASH, parents: `${BASE} 5555555555555555555555555555555555555555`, subject: 'raw' })
          + record({ hash: OTHER.replace(/3/g, '4'), parents: OTHER, subject: 'raw2' });
      }
      if (args[0] === 'log') return record({ hash: BASE, parents: '' });
      return '';
    });

    const commits = await service.logPinnedCommit(BASE, 5);

    expect(commits.map(c => c.hash)).toEqual([STASH, BASE]);
    expect(commits[0].refs).toEqual([{ type: 'stash', name: 'stash@{0}' }]);
    expect(commits[0].parents).toEqual([BASE]);
    expect(commits[0].subject).toBe('WIP on main');
  });
});

describe('GitService.getSignatureStatuses', () => {
  const hashOf = (i: number) => i.toString(16).padStart(40, '0');

  it('splits >100 hashes into batches and merges the results', async () => {
    const service = new GitService('/tmp/test-repo');
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      const hashes = args.filter(a => /^[0-9a-f]{40}$/.test(a));
      return hashes.map(h => `${h}\x00N`).join('\n') + '\n';
    });
    const input = Array.from({ length: 150 }, (_, i) => hashOf(i + 1));
    const result = await service.getSignatureStatuses(input);
    expect(calls).toHaveLength(2);
    expect(calls[0].filter(a => /^[0-9a-f]{40}$/.test(a))).toHaveLength(100);
    expect(calls[1].filter(a => /^[0-9a-f]{40}$/.test(a))).toHaveLength(50);
    expect(Object.keys(result)).toHaveLength(150);
    expect(result[hashOf(1)]).toBe('none');
  });

  it('verifies up to three batches at once', async () => {
    const service = new GitService('/tmp/test-repo');
    let running = 0;
    let peak = 0;
    mockExec(service, async (args) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise(r => setTimeout(r, 5));
      running--;
      return args.filter(a => /^[0-9a-f]{40}$/.test(a)).map(h => `${h}\x00G`).join('\n');
    });
    const result = await service.getSignatureStatuses(Array.from({ length: 450 }, (_, i) => hashOf(i + 1)));
    expect(Object.keys(result)).toHaveLength(450);
    expect(peak).toBe(3);
  });

  it('maps %G? codes per hash', async () => {
    const service = new GitService('/tmp/test-repo');
    mockExec(service, async () => `${hashOf(1)}\x00G\n${hashOf(2)}\x00B\n`);
    expect(await service.getSignatureStatuses([hashOf(1), hashOf(2)]))
      .toEqual({ [hashOf(1)]: 'good', [hashOf(2)]: 'unverified' });
  });

  it('returns {} and does not throw or surface a warning when git fails', async () => {
    const service = new GitService('/tmp/test-repo');
    const shown: string[] = [];
    service.setWarningHandler(m => shown.push(m));
    mockExec(service, async () => { throw new Error('gpg failed'); });
    await expect(service.getSignatureStatuses([hashOf(1)])).resolves.toEqual({});
    expect(shown).toEqual([]);
  });
});
