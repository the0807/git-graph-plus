import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'events';
import { GitService } from '../git-service';
import { PREDICTION_BUDGET_MS } from '../conflict-predictor';

// predictConflicts / predictRebaseConflicts run `git merge-tree` through
// exec (mergeTreeCheck), whose spawn is mocked here. The happy paths run against real git in the
// integration suite; here we mock spawn to exercise the fallbacks that real
// git on the CI box won't reproduce: old git (<2.40) rejecting --merge-base,
// transient errors, and empty replay ranges.
import * as childProcess from 'child_process';
vi.mock('child_process', () => ({ spawn: vi.fn() }));

interface SpawnResponse { stdout?: string; stderr?: string; code: number; }

function fakeProc() {
  const proc = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    stdin: { write: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn>; on: ReturnType<typeof vi.fn> };
    kill: ReturnType<typeof vi.fn>;
  };
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.stdin = { write: vi.fn(), end: vi.fn(), on: vi.fn() };
  proc.kill = vi.fn();
  return proc;
}

const spawnMock = vi.mocked(childProcess.spawn);
// Per-spawn scripted responses, consumed in call order.
let responses: SpawnResponse[] = [];
let spawnArgs: string[][] = [];
// Runs on each spawn, e.g. to move the clock while a probe runs.
let onSpawn: (() => void) | null = null;

beforeEach(() => {
  responses = [];
  spawnArgs = [];
  onSpawn = null;
  spawnMock.mockImplementation((_bin: string, args: readonly string[]) => {
    spawnArgs.push([...args]);
    onSpawn?.();
    const proc = fakeProc();
    const resp = responses.shift() ?? { code: 0 };
    // Emit asynchronously, the way a real child would, after the caller has
    // attached its data/end/close listeners. mergeTreeCheck now reads the
    // streams via exec()'s bufferStream, which resolves on 'end' — so each
    // stream must end before 'close', or exec waits forever.
    queueMicrotask(() => {
      if (resp.stdout) proc.stdout.emit('data', Buffer.from(resp.stdout));
      proc.stdout.emit('end');
      if (resp.stderr) proc.stderr.emit('data', Buffer.from(resp.stderr));
      proc.stderr.emit('end');
      proc.emit('close', resp.code);
    });
    return proc as unknown as ReturnType<typeof childProcess.spawn>;
  });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('predictConflicts fallbacks', () => {
  it('falls back to the no-merge-base form when git rejects --merge-base (old git)', async () => {
    const service = new GitService('/tmp/repo');
    responses = [
      // First call carries --merge-base and is rejected by old git.
      { stderr: 'error: unknown option `merge-base=...`', code: 129 },
      // Fallback call (no --merge-base) succeeds with no conflict.
      { code: 0 },
    ];
    const result = await service.predictConflicts('ours', 'theirs', 'base');
    expect(result).toEqual({ hasConflict: false, files: [] });
    // Two spawns: the rejected --merge-base attempt, then the fallback.
    expect(spawnArgs).toHaveLength(2);
    expect(spawnArgs[0].join(' ')).toContain('--merge-base=base');
    expect(spawnArgs[1].join(' ')).not.toContain('--merge-base');
  });

  it('reports conflicting files from the structured file-info section, deduped across stages', async () => {
    const service = new GitService('/tmp/repo');
    // Real `merge-tree --write-tree` output: tree OID, then one
    // "<mode> <oid> <stage>\t<path>" line per conflicted index entry (each
    // file shows up at stages 1/2/3), a blank line, then the prose messages.
    const treeOid = 'a'.repeat(40);
    const oid = (n: number) => n.toString(16).padStart(40, '0');
    responses = [{
      code: 1,
      stdout:
        `${treeOid}\n` +
        `100644 ${oid(1)} 1\tsrc/a.ts\n` +
        `100644 ${oid(2)} 2\tsrc/a.ts\n` +
        `100644 ${oid(3)} 3\tsrc/a.ts\n` +
        `100644 ${oid(4)} 1\tsrc/b.ts\n` +
        `100644 ${oid(5)} 2\tsrc/b.ts\n` +
        `100644 ${oid(6)} 3\tsrc/b.ts\n` +
        `\n` +
        `Auto-merging src/a.ts\n` +
        `CONFLICT (content): Merge conflict in src/a.ts\n` +
        `Auto-merging src/b.ts\n` +
        `CONFLICT (content): Merge conflict in src/b.ts\n`,
    }];
    const result = await service.predictConflicts('ours', 'theirs', 'base');
    expect(result.hasConflict).toBe(true);
    expect(result.files).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('parses the path for a modify/delete conflict (not the commit hash in the prose)', async () => {
    const service = new GitService('/tmp/repo');
    // The prose line embeds " in <hash>" multiple times; the old regex grabbed
    // the hash. The file-info section carries the real path.
    const treeOid = 'b'.repeat(40);
    responses = [{
      code: 1,
      stdout:
        `${treeOid}\n` +
        `100644 ${'1'.repeat(40)} 1\tg.txt\n` +
        `100644 ${'3'.repeat(40)} 3\tg.txt\n` +
        `\n` +
        `CONFLICT (modify/delete): g.txt deleted in ${'c'.repeat(40)} and modified in ${'d'.repeat(40)}. Version ${'d'.repeat(40)} of g.txt left in tree.\n`,
    }];
    const result = await service.predictConflicts('ours', 'theirs', 'base');
    expect(result.hasConflict).toBe(true);
    expect(result.files).toEqual(['g.txt']);
  });

  it('decodes a C-quoted path in the file-info section', async () => {
    const service = new GitService('/tmp/repo');
    responses = [{
      code: 1,
      stdout: `${'b'.repeat(40)}\n100644 ${'1'.repeat(40)} 2\t"a\\tb \\"q\\".txt"\n\nCONFLICT (content): ...\n`,
    }];
    const result = await service.predictConflicts('ours', 'theirs', 'base');
    expect(result.files).toEqual(['a\tb "q".txt']);
  });

  it('surfaces a conflict even when no file-info entries are present', async () => {
    const service = new GitService('/tmp/repo');
    responses = [{
      code: 1,
      stdout: `${'e'.repeat(40)}\n\nCONFLICT (rename/rename): foo renamed to bar and baz\n`,
    }];
    const result = await service.predictConflicts('ours', 'theirs', 'base');
    expect(result.hasConflict).toBe(true);
    expect(result.files).toEqual([]);
  });

  // Not "no conflict": git never got to compare the trees.
  it('reports unknown when both the primary and fallback checks error out', async () => {
    const service = new GitService('/tmp/repo');
    responses = [
      // Primary (with --merge-base): a real error, not an unknown-option.
      { stderr: 'fatal: not a valid object name', code: 128 },
      // Fallback (no --merge-base): also errors.
      { stderr: 'fatal: not a valid object name', code: 128 },
    ];
    const result = await service.predictConflicts('ours', 'theirs', 'base');
    expect(result).toEqual({ hasConflict: false, files: [], unknown: true });
    expect(spawnArgs).toHaveLength(2);
  });
});

describe('predictCherryPickConflicts fallbacks', () => {
  it('reports unknown when a commit cannot be probed', async () => {
    const service = new GitService('/tmp/repo');
    responses = [
      { stderr: 'fatal: not a valid object name', code: 128 },
      { stderr: 'fatal: not a valid object name', code: 128 },
    ];
    const result = await service.predictCherryPickConflicts(['c1']);
    expect(result).toEqual({ hasConflict: false, files: [], unknown: true });
  });
});

describe('predictRebaseConflicts fallbacks', () => {
  it('returns no-conflict for an empty replay range (branch fully merged)', async () => {
    const service = new GitService('/tmp/repo');
    // merge-base resolves, the rev-list of commits to replay is empty.
    (service as never as { exec: (a: string[]) => Promise<string> }).exec = vi.fn(async (args: string[]) => {
      if (args[0] === 'merge-base') return 'basehash\n';
      if (args[0] === 'log') return '\n';
      return '';
    });
    const result = await service.predictRebaseConflicts('branch', 'onto');
    expect(result).toEqual({ hasConflict: false, files: [] });
    // No merge-tree spawn needed when there's nothing to replay.
    expect(spawnArgs).toHaveLength(0);
  });

  it('falls back to a single merge-tree check when no merge base exists', async () => {
    const service = new GitService('/tmp/repo');
    // mergeTreeCheck now runs through exec too, so drive everything via the exec
    // mock: no merge base, and a single clean merge-tree probe.
    const execMock = vi.fn(async (args: string[]) => {
      if (args[0] === 'merge-base') throw new Error('no merge base');
      return ''; // merge-tree: clean (exit 0, no conflict output)
    });
    (service as never as { exec: (a: string[]) => Promise<string> }).exec = execMock;
    const result = await service.predictRebaseConflicts('branch', 'onto');
    expect(result).toEqual({ hasConflict: false, files: [] });
    const mergeTreeCalls = execMock.mock.calls.filter(c => (c[0] as string[])[0] === 'merge-tree');
    expect(mergeTreeCalls).toHaveLength(1);
  });

  it('reports unknown when there is no merge base and the single check errors out', async () => {
    const service = new GitService('/tmp/repo');
    (service as never as { exec: (a: string[]) => Promise<string> }).exec = vi.fn(async (args: string[]) => {
      if (args[0] === 'merge-base') throw new Error('no merge base');
      throw Object.assign(new Error('merge-tree failed'), { stdout: '', stderr: 'fatal: bad object', exitCode: 128 });
    });
    const result = await service.predictRebaseConflicts('branch', 'onto');
    expect(result.unknown).toBe(true);
    expect(result.hasConflict).toBe(false);
  });
});

describe('replay limits', () => {
  const tree = 'b'.repeat(40);

  it('reports "could not check" once the time budget runs out, not a verdict on part of the commits', async () => {
    const service = new GitService('/tmp/repo');
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    onSpawn = () => { now += PREDICTION_BUDGET_MS; };
    responses = [{ stdout: `${tree}\n`, code: 0 }];

    const result = await service.predictCherryPickConflicts(['c1', 'c2', 'c3']);
    expect(result).toEqual({ hasConflict: false, files: [], unknown: true });
    expect(spawnArgs).toHaveLength(1);
  });

  it('still reports a conflict found before the budget runs out', async () => {
    const service = new GitService('/tmp/repo');
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    onSpawn = () => { now += PREDICTION_BUDGET_MS - 1; };
    responses = [{ stdout: `${tree}\n100644 ${'c'.repeat(40)} 2\tx.ts\n\nCONFLICT (content)\n`, code: 1 }];

    const result = await service.predictCherryPickConflicts(['c1', 'c2']);
    expect(result).toEqual({ hasConflict: true, files: ['x.ts'] });
  });

  it('probes every commit, with no cap on their number, while time remains', async () => {
    const service = new GitService('/tmp/repo');
    const commits = Array.from({ length: 30 }, (_, i) => `c${i}`);
    responses = commits.map(() => ({ stdout: `${tree}\n`, code: 0 }));

    const result = await service.predictCherryPickConflicts(commits);
    expect(result).toEqual({ hasConflict: false, files: [] });
    expect(spawnArgs).toHaveLength(30);
  });

  it('stops probing once the request is aborted', async () => {
    const service = new GitService('/tmp/repo');
    const abort = new AbortController();
    onSpawn = () => abort.abort();
    responses = [{ stdout: `${tree}\n`, code: 0 }];

    const result = await service.predictCherryPickConflicts(['c1', 'c2', 'c3'], { signal: abort.signal });
    expect(result.unknown).toBe(true);
    expect(spawnArgs).toHaveLength(1);
  });
});
