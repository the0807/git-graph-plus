import { describe, it, expect } from 'vitest';
import { GitService } from '../git-service';
import { mockExec } from './git-service.helpers';

describe('GitService.getSignatureStatuses', () => {
  const hashOf = (i: number) => i.toString(16).padStart(40, '0');

  it('splits >100 hashes into batches and merges the results', async () => {
    const service = new GitService('/tmp/test-repo');
    const calls: string[][] = [];
    mockExec(service, async (args) => {
      calls.push(args);
      const hashes = args.filter(a => /^[0-9a-f]{40}$/.test(a));
      return hashes.map(h => `\x1e${h}\x00N\x00\n`).join('');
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
      return args.filter(a => /^[0-9a-f]{40}$/.test(a)).map(h => `\x1e${h}\x00G\x00\n`).join('');
    });
    const result = await service.getSignatureStatuses(Array.from({ length: 450 }, (_, i) => hashOf(i + 1)));
    expect(Object.keys(result)).toHaveLength(450);
    expect(peak).toBe(3);
  });

  it('maps the code and the report of several lines per hash', async () => {
    const service = new GitService('/tmp/test-repo');
    mockExec(service, async () => `\x1e${hashOf(1)}\x00G\x00gpg: Signature made today\ngpg: Good signature\n\n`
      + `\x1e${hashOf(2)}\x00B\x00gpg: Signature made today\ngpg: BAD signature\n\n\x1e${hashOf(3)}\x00B\x00\n`);
    expect(await service.getSignatureStatuses([hashOf(1), hashOf(2), hashOf(3)]))
      .toEqual({ [hashOf(1)]: 'good', [hashOf(2)]: 'bad', [hashOf(3)]: 'unverified' });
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
