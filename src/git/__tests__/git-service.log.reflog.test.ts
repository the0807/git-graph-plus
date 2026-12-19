import { LOCAL_SOURCE } from '../source-filter';
import { describe, it, expect, beforeEach } from 'vitest';
import { GitService } from '../git-service';
import { mockExec, seedRemoteNames } from './git-service.helpers';

type ExecOpts = { stdin?: string } | undefined;

const MAIN = 'a'.repeat(40);
const DANGLING = 'd'.repeat(40);
const BASE = 'b'.repeat(40);

function record(hash: string, parents: string, refs = ''): string {
  return '\x01\x02\x03' + [hash, hash.slice(0, 7), 'A', 'a@x', '2024-01-01T00:00:00+00:00', 'C', 'c@x',
    '2024-01-01T00:00:00+00:00', `s-${hash.slice(0, 1)}`, parents, refs, ''].join('\x00');
}

describe('GitService.log with includeReflog (issue #64)', () => {
  let service: GitService;
  let calls: Array<{ args: string[]; opts: ExecOpts }>;
  const mainLog = () => calls.find(c => c.args[0] === 'log' && c.args.some(a => a.startsWith('--format=%x01')))!;

  function mock(reflogOut: string | Error) {
    mockExec(service, async (args: string[], opts?: ExecOpts) => {
      calls.push({ args, opts });
      if (args[0] === 'log' && args.includes('-g')) {
        if (reflogOut instanceof Error) throw reflogOut;
        return reflogOut;
      }
      if (args[0] === 'log' && args.some(a => a.startsWith('--format=%x01'))) {
        return record(MAIN, BASE, 'HEAD -> main') + record(DANGLING, BASE) + record(BASE, '');
      }
      return '';
    });
  }

  beforeEach(() => {
    service = new GitService('/tmp/test-repo');
    calls = [];
    seedRemoteNames(service, []);
  });

  it('walks only the HEAD and local-branch reflogs (never refs/stash)', async () => {
    mock(`${MAIN}\n${DANGLING}\n${MAIN}\n`);
    await service.log({ limit: 10, includeReflog: true });
    const reflogCall = calls.find(c => c.args.includes('-g'))!;
    expect(reflogCall.args).toEqual(['log', '-g', '--format=%H', 'HEAD', '--glob=refs/heads', '--']);
  });

  it('feeds the deduped reflog hashes to the main log via --stdin', async () => {
    mock(`${MAIN}\n${DANGLING}\n${MAIN}\n`);
    await service.log({ limit: 10, includeReflog: true });
    const call = mainLog();
    expect(call.args).toContain('--stdin');
    expect(call.opts?.stdin).toBe(`${MAIN}\n${DANGLING}\n`);
  });

  it('reads the reflog alongside the stash list, not after it', async () => {
    let releaseStash!: (v: string) => void;
    mock(`${MAIN}\n`);
    const mocked = (service as any).exec;
    (service as any).exec = (args: string[], opts?: ExecOpts) =>
      args[0] === 'stash' ? new Promise<string>(r => { releaseStash = r; }) : mocked(args, opts);
    const pending = service.log({ limit: 10, includeReflog: true });
    await new Promise(r => setTimeout(r, 0));
    expect(calls.some(c => c.args.includes('-g'))).toBe(true);
    releaseStash('');
    await pending;
  });

  it('flags commits no ref reaches as unreachable', async () => {
    mock(`${DANGLING}\n`);
    const commits = await service.log({ limit: 10, includeReflog: true });
    const byHash = Object.fromEntries(commits.map(c => [c.hash, c]));
    expect(byHash[DANGLING].unreachable).toBe(true);
    expect(byHash[MAIN].unreachable).toBeUndefined();
    expect(byHash[BASE].unreachable).toBeUndefined();
  });

  it('is off by default: no reflog walk, no --stdin, no flags', async () => {
    mock(`${DANGLING}\n`);
    const commits = await service.log({ limit: 10 });
    expect(calls.some(c => c.args.includes('-g'))).toBe(false);
    expect(mainLog().args).not.toContain('--stdin');
    expect(commits.some(c => c.unreachable)).toBe(false);
  });

  it('ignores the reflog when a branch or remote filter is active', async () => {
    mock(`${DANGLING}\n`);
    await service.log({ limit: 10, includeReflog: true, branches: ['main'] });
    await service.log({ limit: 10, includeReflog: true, remoteFilter: [LOCAL_SOURCE] });
    expect(calls.some(c => c.args.includes('-g'))).toBe(false);
  });

  it('falls back to the normal graph when the reflog cannot be read', async () => {
    mock(new Error('fatal: your current branch does not have any commits yet'));
    const commits = await service.log({ limit: 10, includeReflog: true });
    expect(mainLog().args).not.toContain('--stdin');
    expect(commits.length).toBeGreaterThan(0);
  });
});
