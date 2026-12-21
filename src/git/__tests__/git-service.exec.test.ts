import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'events';
import { GitService, GitError } from '../git-service';

// Mock child_process so we can drive the spawned process by hand: emit stdout
// to trigger the buffer-overflow guard, or withhold 'close' to trigger the
// timeout guard. These two paths in GitService.exec are the safety net that
// keeps a pathological git invocation from OOMing or hanging the extension
// host, so they're worth exercising even though they can't run real git.
import * as childProcess from 'child_process';
vi.mock('child_process', () => ({ spawn: vi.fn() }));
import * as textDecoding from '../text-decoding';
vi.mock('../text-decoding', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../text-decoding')>();
  return { ...actual, decodeContent: vi.fn(actual.decodeContent) };
});

// Minimal stream stand-in. bufferStream only uses on('data'|'end'|'error') and
// destroy(), so a plain EventEmitter avoids the real Readable's internal
// setImmediate scheduling (which deadlocks against fake timers).
function fakeStream() {
  const s = new EventEmitter() as EventEmitter & { destroy: ReturnType<typeof vi.fn> };
  s.destroy = vi.fn();
  return s;
}

function fakeProc() {
  const proc = new EventEmitter() as EventEmitter & {
    stdout: ReturnType<typeof fakeStream>;
    stderr: ReturnType<typeof fakeStream>;
    stdin: { write: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };
    kill: ReturnType<typeof vi.fn>;
  };
  proc.stdout = fakeStream();
  proc.stderr = fakeStream();
  proc.stdin = { write: vi.fn(), end: vi.fn(), on: vi.fn() } as never;
  proc.kill = vi.fn();
  return proc;
}

const spawnMock = vi.mocked(childProcess.spawn);

describe('GitService.exec safety guards', () => {
  let service: GitService;
  let proc: ReturnType<typeof fakeProc>;

  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const setPlatform = (value: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value });

  beforeEach(() => {
    vi.useFakeTimers();
    // The POSIX kill path unless a test asks for Windows' taskkill.
    setPlatform('linux');
    service = new GitService('/tmp/test-repo');
    proc = fakeProc();
    spawnMock.mockReturnValue(proc as unknown as ReturnType<typeof childProcess.spawn>);
  });

  afterEach(() => {
    // Discards killHard()'s pending 5s SIGKILL timer so it can't leak.
    vi.useRealTimers();
    vi.clearAllMocks();
    Object.defineProperty(process, 'platform', platform);
  });

  it('rejects with a GitError when stdout exceeds maxBufferBytes', async () => {
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> })
      .exec(['version'], { maxBufferBytes: 4 });
    // 11 bytes against a 4-byte cap → overflow.
    proc.stdout.emit('data', Buffer.from('hello world'));
    await expect(p).rejects.toThrow(/exceeded 4 bytes/);
    await expect(p).rejects.toBeInstanceOf(GitError);
    // The guard must terminate the runaway process.
    expect(proc.kill).toHaveBeenCalled();
  });

  it('rejects with a GitError when the command exceeds its timeout', async () => {
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> })
      .exec(['version'], { timeout: 20 });
    // Attach the rejection handler before advancing time, so the timeout
    // reject never momentarily looks "unhandled" between fire and assert.
    const assertion = expect(p).rejects.toThrow(/timed out after 20ms/);
    // Never emit 'close'; let the timeout timer fire.
    await vi.advanceTimersByTimeAsync(20);
    await assertion;
    expect(proc.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('gives a command that changes the repository ten minutes, whatever shorter default is set', async () => {
    service.setDefaultTimeout(1000);
    const assertion = expect(service.amendCommit({ keepMessage: true })).rejects.toThrow(/timed out after 600000ms/);
    await vi.advanceTimersByTimeAsync(600_000);
    await assertion;
  });

  it('uses a 60s default timeout when none is given', async () => {
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> })
      .exec(['version']);
    const assertion = expect(p).rejects.toThrow(/timed out after 60000ms/);
    // Never emit 'close'; let the default timeout timer fire.
    await vi.advanceTimersByTimeAsync(60000);
    await assertion;
    expect(proc.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('honors a default timeout overridden via setDefaultTimeout', async () => {
    service.setDefaultTimeout(120000);
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> })
      .exec(['version']);
    const assertion = expect(p).rejects.toThrow(/timed out after 120000ms/);
    await vi.advanceTimersByTimeAsync(120000);
    await assertion;
    expect(proc.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('ignores a non-positive default timeout and keeps the 60s fallback', async () => {
    service.setDefaultTimeout(0);
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> })
      .exec(['version']);
    const assertion = expect(p).rejects.toThrow(/timed out after 60000ms/);
    await vi.advanceTimersByTimeAsync(60000);
    await assertion;
  });

  it('cancels the SIGKILL follow-up once the timed-out process exits', async () => {
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> })
      .exec(['version'], { timeout: 20 });
    const assertion = expect(p).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(20);
    await assertion;
    proc.emit('close', null);
    await vi.advanceTimersByTimeAsync(5000);
    expect(proc.kill).toHaveBeenCalledTimes(1);
    expect(proc.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('on Windows, kills the whole process tree with taskkill', async () => {
    setPlatform('win32');
    (proc as unknown as { pid: number }).pid = 4242;
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> })
      .exec(['version'], { timeout: 20 });
    const assertion = expect(p).rejects.toThrow(/timed out/);
    spawnMock.mockReturnValueOnce(fakeProc() as unknown as ReturnType<typeof childProcess.spawn>);
    await vi.advanceTimersByTimeAsync(20);
    await assertion;
    expect(spawnMock).toHaveBeenLastCalledWith('taskkill', ['/pid', '4242', '/T', '/F'], expect.anything());
  });

  it('closes stdin when there is nothing to send, so git never waits on it', async () => {
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> }).exec(['version']);
    expect(proc.stdin.end).toHaveBeenCalled();
    expect(proc.stdin.write).not.toHaveBeenCalled();
    proc.stdout.emit('end');
    proc.stderr.emit('end');
    proc.emit('close', 0);
    await p;
  });

  it('writes an empty stdin and closes it, rather than leaving it open', async () => {
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> }).exec(['cat-file', '--batch'], { stdin: '' });
    expect(proc.stdin.write).toHaveBeenCalledWith('');
    expect(proc.stdin.end).toHaveBeenCalled();
    proc.stdout.emit('end');
    proc.stderr.emit('end');
    proc.emit('close', 0);
    await p;
  });

  it('rejects with a GitError when git cannot be spawned', async () => {
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> }).exec(['version']);
    proc.emit('error', new Error('spawn git ENOENT'));
    await expect(p).rejects.toThrow(/ENOENT/);
    await expect(p).rejects.toBeInstanceOf(GitError);
  });

  it('rejects instead of hanging when decoding the output throws', async () => {
    vi.mocked(textDecoding.decodeContent).mockImplementationOnce(() => { throw new Error('bad encoding'); });
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> })
      .exec(['show', 'HEAD:a.txt'], { decode: 'content' });
    proc.stdout.emit('data', Buffer.from('x'));
    proc.stdout.emit('end');
    proc.stderr.emit('end');
    proc.emit('close', 0);
    await expect(p).rejects.toThrow('bad encoding');
  });

  it('resolves with stdout on a clean exit (control case)', async () => {
    const p = (service as never as { exec: (a: string[], o?: object) => Promise<string> })
      .exec(['version']);
    proc.stdout.emit('data', Buffer.from('git version 2.40.0'));
    proc.stdout.emit('end');
    proc.stderr.emit('end');
    proc.emit('close', 0);
    await expect(p).resolves.toBe('git version 2.40.0');
  });

  it('spawns git without a console window (Windows)', () => {
    void (service as never as { exec: (a: string[], o?: object) => Promise<string> })
      .exec(['version']).catch(() => { /* never settled here */ });
    expect(spawnMock.mock.calls[0][2]).toMatchObject({ windowsHide: true });
  });
});
