import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'events';
import { GitService, GitError } from '../git-service';

// `git difftool` hands the comparison to a GUI tool and git stays alive until
// that tool exits. GitService.openExternalDiff must therefore spawn it detached
// and return as soon as the process has launched, never awaiting 'close'.
// Driving the spawned process by hand (same pattern as
// git-service.exec.test.ts) pins the argument construction, the
// first-parent / empty-tree base resolution, and the non-blocking contract.
import * as childProcess from 'child_process';
import { mockExec } from './git-service.helpers';
vi.mock('child_process', () => ({ spawn: vi.fn() }));
const logged = vi.hoisted(() => [] as string[]);
vi.mock('../../utils/log', () => ({ logWarning: (m: string) => { logged.push(m); } }));

function fakeProc() {
  const proc = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    stdin: { write: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };
    kill: ReturnType<typeof vi.fn>;
    unref: ReturnType<typeof vi.fn>;
  };
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.stdin = { write: vi.fn(), end: vi.fn() };
  proc.kill = vi.fn();
  proc.unref = vi.fn();
  return proc;
}

const spawnMock = vi.mocked(childProcess.spawn);

describe('GitService.openExternalDiff', () => {
  let service: GitService;
  let proc: ReturnType<typeof fakeProc>;
  let spawnArgs: string[];

  beforeEach(() => {
    service = new GitService('C:\\repo');
    proc = fakeProc();
    spawnArgs = [];
    spawnMock.mockImplementation((_bin: string, args: readonly string[]) => {
      spawnArgs = [...args];
      // A real child emits 'spawn' asynchronously, after the caller has
      // attached its listeners; emit on a microtask to mirror that.
      queueMicrotask(() => proc.emit('spawn'));
      return proc as unknown as ReturnType<typeof childProcess.spawn>;
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // Stub GitService.exec: `config --get <key>` answers from `config` (unset
  // keys exit 1 like real git), everything else goes to `rest`.
  function stubGit(
    config: Record<string, string>,
    rest: (args: string[]) => Promise<string> = async () => 'parentsha\n',
  ) {
    const exec = vi.fn(async (args: string[]) => {
      if (args[0] === 'config' && args[1] === '--get') {
        const v = config[args[2]];
        if (v === undefined) throw new GitError('', 1, args);
        return `${v}\n`;
      }
      return rest(args);
    });
    mockExec(service, exec);
    return exec;
  }

  it('spawns git difftool detached against the resolved first parent', async () => {
    stubGit({ 'diff.tool': 'bc' }, async (args) => {
      if (args[0] === 'rev-parse' && args.includes('--verify')) return 'parentsha\n';
      throw new Error(`unexpected git call: ${args.join(' ')}`);
    });

    await expect(service.openExternalDiff({ hash: 'abc123' }, 'assets/logo.bin')).resolves.toBe('launched');

    expect(spawnArgs).toEqual([
      '-c', 'core.quotePath=false', '-c', 'log.showSignature=false', '-c', 'i18n.logOutputEncoding=UTF-8',
      'difftool', '--no-prompt', 'parentsha', 'abc123', '--', ':(literal)assets/logo.bin',
    ]);
    const opts = spawnMock.mock.calls[0][2] as { detached?: boolean; cwd?: string; stdio?: string };
    expect(opts.detached).toBe(true);
    expect(opts.cwd).toBe('C:\\repo');
    expect(opts.stdio).toBe('ignore');
    // The GUI tool may outlive the extension host; the child must be unref'd.
    expect(proc.unref).toHaveBeenCalled();
  });

  it('does not wait for the GUI tool to exit (resolves while the process is still running)', async () => {
    stubGit({ 'diff.tool': 'bc' });

    // No 'close' is ever emitted by the mock, yet the call must resolve.
    await expect(service.openExternalDiff({ hash: 'abc123' }, 'file.bin')).resolves.toBe('launched');
    expect(proc.unref).toHaveBeenCalledTimes(1);
  });

  it('launches nothing and resolves none when no difftool is configured', async () => {
    const exec = stubGit({});

    await expect(service.openExternalDiff({ hash: 'abc123' }, 'file.bin')).resolves.toBe('none');

    expect(spawnMock).not.toHaveBeenCalled();
    const keys = exec.mock.calls.filter(([a]) => a[0] === 'config').map(([a]) => a[2]).sort();
    expect(keys).toEqual(['diff.guitool', 'diff.tool', 'merge.guitool', 'merge.tool']);
  });

  it('launches nothing for a terminal-only tool such as vimdiff, which would hang unseen', async () => {
    stubGit({ 'diff.tool': 'vimdiff' });
    await expect(service.openExternalDiff({ hash: 'abc123' }, 'file.bin')).resolves.toBe('terminal');
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('launches the GUI tool even when the plain tool is a terminal one', async () => {
    stubGit({ 'diff.tool': 'vimdiff', 'diff.guitool': 'meld' });
    await expect(service.openExternalDiff({ hash: 'abc123' }, 'file.bin')).resolves.toBe('launched');
  });

  it('accepts merge.tool as the fallback git difftool uses', async () => {
    stubGit({ 'merge.tool': 'meld' });

    await expect(service.openExternalDiff({ hash: 'abc123' }, 'file.bin')).resolves.toBe('launched');
    expect(spawnArgs).not.toContain('--gui');
  });

  it('passes --gui when a GUI difftool is configured', async () => {
    stubGit({ 'diff.tool': 'vimdiff', 'diff.guitool': 'meld' });

    await service.openExternalDiff({ hash: 'abc123' }, 'file.bin');

    expect(spawnArgs).toEqual([
      '-c', 'core.quotePath=false', '-c', 'log.showSignature=false', '-c', 'i18n.logOutputEncoding=UTF-8',
      'difftool', '--no-prompt', '--gui', 'parentsha', 'abc123', '--', ':(literal)file.bin',
    ]);
  });

  it('logs a difftool that exits non-zero after launch, without the panel warning', async () => {
    stubGit({ 'diff.tool': 'bc' });
    const warnings: string[] = [];
    service.setWarningHandler((m) => warnings.push(m));
    logged.length = 0;

    await service.openExternalDiff({ hash: 'abc123' }, 'file.bin');
    proc.emit('exit', 1);
    expect(logged).toEqual(['external difftool exited with code 1']);
    expect(warnings).toEqual([]);
  });

  it('stays quiet when the difftool exits cleanly', async () => {
    stubGit({ 'diff.tool': 'bc' });
    const warnings: string[] = [];
    service.setWarningHandler((m) => warnings.push(m));

    logged.length = 0;

    await service.openExternalDiff({ hash: 'abc123' }, 'file.bin');
    proc.emit('exit', 0);
    expect(logged).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('falls back to the empty tree for a root commit (no parent)', async () => {
    stubGit({ 'diff.tool': 'bc' }, async (args) => {
      if (args[0] === 'rev-parse' && args.includes('--show-object-format')) return 'sha1\n';
      // The parent probe (`--verify --quiet`) exits non-zero for a root commit.
      throw new GitError('', 1, args);
    });

    await service.openExternalDiff({ hash: 'root123' }, 'file.bin');

    expect(spawnArgs).toContain('4b825dc642cb6eb9a060e54bf8d69288fbee4904');
    expect(spawnArgs).toContain('root123');
  });

  it('rejects when the process cannot be spawned (git missing)', async () => {
    stubGit({ 'diff.tool': 'bc' });
    spawnMock.mockImplementationOnce((_bin: string, args: readonly string[]) => {
      spawnArgs = [...args];
      queueMicrotask(() => proc.emit('error', new Error('spawn git ENOENT')));
      return proc as unknown as ReturnType<typeof childProcess.spawn>;
    });

    await expect(service.openExternalDiff({ hash: 'abc123' }, 'file.bin')).rejects.toThrow('ENOENT');
    expect(proc.unref).not.toHaveBeenCalled();
  });

  it('rejects unsafe refs and paths before spawning', async () => {
    await expect(service.openExternalDiff({ hash: '--upload-pack=evil' }, 'file.bin')).rejects.toThrow();
    await expect(service.openExternalDiff({ hash: 'abc123' }, '../escape.bin')).rejects.toThrow();
    await expect(service.openExternalDiff({ hash: 'abc123' }, '')).rejects.toThrow();
    expect(spawnMock).not.toHaveBeenCalled();
  });

  describe('comparing refs (#138)', () => {
    /** What git is asked to open, after `difftool --no-prompt`. */
    const sides = () => spawnArgs.slice(spawnArgs.indexOf('--no-prompt') + 1);
    /** Answers for a repo whose objects are `objects` (`ref:path`). */
    function repo(objects: string[], raw = ':100644 100644 a b M\tf\n') {
      return stubGit({ 'diff.tool': 'bc' }, async (args) => {
        if (args[0] === 'diff') return raw;
        if (args[0] === 'cat-file' && !objects.includes(args[2])) throw new GitError('', 1, args);
        return 'parentsha\n';
      });
    }

    it('opens the two refs, a selection from its oldest commit\'s parent, or the working tree', async () => {
      repo([]);
      await service.openExternalDiff({ ref1: 'old', ref2: 'new' }, 'f');
      expect(sides()).toEqual(['old', 'new', '--', ':(literal)f']);
      await service.openExternalDiff({ ref1: 'old^', ref2: 'new' }, 'f');
      expect(sides()).toEqual(['parentsha', 'new', '--', ':(literal)f']);
      await service.openExternalDiff({ ref1: 'old', ref2: null }, 'f');
      expect(sides()).toEqual(['old', '--', ':(literal)f']);
    });

    it('opens a renamed file against its old path, also for one commit', async () => {
      repo(['old:a', 'new:b', 'parentsha:a']);
      await service.openExternalDiff({ ref1: 'old', ref2: 'new' }, 'b', 'a');
      expect(sides()).toEqual(['old:a', 'new:b']);
      await service.openExternalDiff({ ref1: 'old', ref2: null }, 'b', 'a');
      expect(sides()).toEqual(['old:a', '--', ':(literal)b']);
      await service.openExternalDiff({ hash: 'new' }, 'b', 'a');
      expect(sides()).toEqual(['parentsha:a', 'new:b']);
    });

    it('opens by path when the old path is not on the older side', async () => {
      repo(['new:c']);
      await service.openExternalDiff({ ref1: 'old', ref2: 'new' }, 'c', 'b');
      expect(sides()).toEqual(['old', 'new', '--', ':(literal)c']);
    });

    it('says so instead of starting nothing when both sides are the same', async () => {
      repo([], '');
      await expect(service.openExternalDiff({ ref1: 'old^', ref2: 'new' }, 'f')).resolves.toBe('unchanged');
      expect(spawnMock).not.toHaveBeenCalled();
    });

    it('rejects unsafe refs and old paths', async () => {
      await expect(service.openExternalDiff({ ref1: '--evil', ref2: 'new' }, 'f')).rejects.toThrow();
      await expect(service.openExternalDiff({ ref1: 'old', ref2: '--evil' }, 'f')).rejects.toThrow();
      await expect(service.openExternalDiff({ hash: 'new' }, 'f', '../a')).rejects.toThrow();
      expect(spawnMock).not.toHaveBeenCalled();
    });
  });
});
