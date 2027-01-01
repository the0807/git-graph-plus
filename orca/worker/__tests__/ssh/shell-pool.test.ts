import { randomBytes } from 'crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shellQuote } from '../../ssh/quote';
import { ConnectionLostError, RemoteOverflowError, RemoteTimeoutError } from '../../ssh/remote-shell';
import { ShellPool, sshArgs, sshEnv, type RemoteRun } from '../../ssh/shell-pool';
import { localSh, SSH_CONFIG, SSH_SERVERS } from './test-shell';

const sh = localSh();
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const NASTY = ['a b', "it's", 'x"y', '$(touch pwn)', '`id`', 'l1\nl2\n', '한글', '', '*', '-n', '\\', 'end\\', '!!', "'"];

describe('shellQuote', () => {
  it('refuses what no argument can hold', () => {
    expect(() => shellQuote('a\0b')).toThrow();
  });
});

type Target = [name: string, command: string, args: string[], shell?: boolean];
const targets: Target[] = [
  ...(sh ? [['a local shell', sh, []], ['a command line', `"${sh}"`, [], true]] as Target[] : []),
  ...SSH_SERVERS.map((name): Target => [name, 'ssh', ['-F', SSH_CONFIG!, ...sshArgs(name)]]),
];

describe.skipIf(!sh)('what is said about a connection', () => {
  const lostBy = async (program: string, script: string) => {
    const pool = new ShellPool(sh!, ['-c', program]);
    try {
      await pool.run('echo ok', { timeoutMs: 20_000, maxBytes: 1000 }).catch(() => {});
      return await pool.run(script, { timeoutMs: 20_000, maxBytes: 1000 }).then(() => null, (err: unknown) => (err instanceof ConnectionLostError ? err.said('\n') : err));
    } finally {
      pool.dispose();
    }
  };

  it('has the reason a server gives on stdout, next to a warning', async () => {
    expect(await lostBy('echo "a warning" >&2; echo "not available"; exit 1', 'true')).toBe('a warning\nnot available');
  });

  it('leaves out how the server greeted once it was connected', async () => {
    expect(await lostBy('echo Welcome; exec sh', 'kill -9 $$; sleep 1')).toBe('');
  });
});

describe.each(targets)('ShellPool on %s', (_name, command, args, shell) => {
  let pool: ShellPool;
  const run = (script: string, options: Partial<RemoteRun> = {}) => pool.run(script, { timeoutMs: 20_000, maxBytes: 50_000_000, ...options });
  const text = async (script: string, options?: Partial<RemoteRun>) => (await run(script, options)).stdout.toString();

  beforeEach(() => { pool = new ShellPool(command, args, { shell }); });
  afterEach(() => pool.dispose());

  it('passes arguments as they are', async () => {
    const result = await run(`printf '%s\\0' ${NASTY.map(shellQuote).join(' ')}`);
    expect(result.stdout.toString()).toBe(NASTY.map(arg => `${arg}\0`).join(''));
    expect(result.stderr.toString()).toBe('');
  });

  it('returns bytes both ways', async () => {
    const bytes = randomBytes(300_000);
    expect((await run('cat', { stdin: bytes })).stdout.equals(bytes)).toBe(true);
  });

  it('gives an empty stdin when there is none', async () => {
    expect(await text('cat; echo end')).toBe('end\n');
    expect(await text('cat; echo end', { stdin: '' })).toBe('end\n');
  });

  it('keeps all of stderr, also what comes before the pid', async () => {
    const results = await Promise.all(Array.from({ length: 50 }, () => run('echo oops >&2; exit 7')));
    for (const { code, stderr } of results) expect([code, stderr.toString()]).toEqual([7, 'oops\n']);
  });

  it('works when the command does not read its stdin', async () => {
    expect((await run('exit 1', { stdin: Buffer.alloc(300_000, 'x') })).code).toBe(1);
    expect(await text('echo next')).toBe('next\n');
  });

  it('returns a large output', async () => {
    expect((await run('head -c 30000000 /dev/zero')).stdout.length).toBe(30_000_000);
  });

  it('ends a command that times out, and uses the shell again', async () => {
    const pid = text('sh -c \'echo $$; exec sleep 30\'', { timeoutMs: 500 });
    await expect(pid).rejects.toThrow(RemoteTimeoutError);
    await expect(run('exec sleep 31', { timeoutMs: 300 })).rejects.toThrow(RemoteTimeoutError);
    await wait(500);
    expect(await text('ps -A -o args 2>/dev/null | grep "[s]leep 31" || true')).toBe('');
    expect(await text('echo next')).toBe('next\n');
  });

  it('stops at the size limit', async () => {
    const error = await run('exec yes', { maxBytes: 100_000 }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(RemoteOverflowError);
    expect((error as RemoteOverflowError).stream).toBe('stdout');
    expect(await text('echo next')).toBe('next\n');
  });

  it('keeps folders and variables of one command out of the next', async () => {
    await run('cd /; X=1; export X');
    const pwd = await text('pwd');
    for (let i = 0; i < 4; i++) expect(await text('pwd; echo "[$X]"')).toBe(`${pwd}[]\n`);
  });
});

describe.skipIf(!sh)('ShellPool', () => {
  const pools: ShellPool[] = [];
  let dir: string;
  const open = (args: string[] = [], options?: ConstructorParameters<typeof ShellPool>[2], command = sh!) => {
    const pool = new ShellPool(command, args, options);
    pools.push(pool);
    return (script: string, run: Partial<RemoteRun> = {}) => pool.run(script, { timeoutMs: 10_000, maxBytes: 1_000_000, ...run });
  };
  const slashes = (path: string) => path.replaceAll('\\', '/');

  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ggp-shell-')); });
  afterEach(() => {
    for (const pool of pools.splice(0)) pool.dispose();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });

  it('drops what the startup files print', async () => {
    const run = open(['-c', `echo WELCOME; echo HELLO >&2; exec ${shellQuote(slashes(sh!))}`]);
    const { stdout, stderr } = await run('echo out; echo err >&2');
    expect([stdout.toString(), stderr.toString()]).toEqual(['out\n', 'err\n']);
  });

  it('runs four at a time, and the fifth when one is done', async () => {
    const run = open();
    const shells = await Promise.all(Array.from({ length: 5 }, async () => (await run('echo $$; sleep 0.3')).stdout.toString()));
    expect(new Set(shells).size).toBe(4);
  });

  it('opens one more shell to end a command when all are busy', async () => {
    const run = open([], { max: 1 });
    const started = Date.now();
    await expect(run('exec sleep 9', { timeoutMs: 200 })).rejects.toThrow(RemoteTimeoutError);
    await run('true');
    expect(Date.now() - started).toBeLessThan(4_000);
  });

  it('ends the connection when the command ignores being ended', async () => {
    const run = open([], { max: 1, killMs: 300 });
    await expect(run("trap '' TERM; while :; do sleep 0.1; done", { timeoutMs: 200 })).rejects.toThrow(RemoteTimeoutError);
    expect((await run('echo next')).stdout.toString()).toBe('next\n');
  });

  // Running it again could push or rebase twice.
  it('fails a running command when the connection drops, and never runs it again', async () => {
    const run = open([], { max: 1 });
    const log = slashes(join(dir, 'log'));
    // The parent of the command is the shell that stands for the connection.
    const lost = run(`echo ran >> ${shellQuote(log)}; kill -9 $$; sleep 5`).catch((err: unknown) => err);
    const next = run('echo next');
    const error = await lost;
    expect(error).toBeInstanceOf(ConnectionLostError);
    expect((error as ConnectionLostError).started).toBe(true);
    expect((await next).stdout.toString()).toBe('next\n');
    expect(readFileSync(log, 'utf8')).toBe('ran\n');
  });

  it('says that nothing was started when it could not connect', async () => {
    const run = open(['-c', 'echo "Permission denied (publickey)." >&2; exit 255']);
    const error = await run('true').catch((err: unknown) => err) as ConnectionLostError;
    expect(error).toBeInstanceOf(ConnectionLostError);
    expect([error.started, error.stderr]).toEqual([false, 'Permission denied (publickey).\n']);
  });

  it('fails when the program is not there', async () => {
    const run = open([], {}, join(dir, 'no-such-ssh'));
    const error = await run('true').catch((err: unknown) => err) as ConnectionLostError;
    expect(error).toBeInstanceOf(ConnectionLostError);
    expect(error.notFound).toBe(true);
  });

  it('gives up on a server that accepts and then says nothing', async () => {
    const run = open(['-c', 'sleep 9'], { max: 1 });
    await expect(run('true', { timeoutMs: 300 })).rejects.toThrow(RemoteTimeoutError);
  });

  it('closes idle shells, and opens them again', async () => {
    const run = open([], { idleMs: 100 });
    const shell = async () => (await run('echo $$')).stdout.toString();
    const first = await shell();
    expect(await shell()).toBe(first);
    await wait(400);
    expect(await shell()).not.toBe(first);
  });

  it('refuses to run after it was disposed of', async () => {
    const run = open();
    pools[0].dispose();
    await expect(run('true')).rejects.toThrow(ConnectionLostError);
  });
});

describe('a command line', () => {
  // Needs no sh, so that it also runs on a Windows without one.
  it('ends with all it started, also a program that stays when its stdin closes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ggp-line-'));
    const [script, started] = [join(dir, 'stays.js'), join(dir, 'pid')];
    writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(started)}, String(process.pid)); setInterval(() => {}, 1000);`);
    const pidOf = () => (existsSync(started) ? Number(readFileSync(started, 'utf8')) : 0);
    const isRunning = (pid: number) => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    const pool = new ShellPool(`"${process.execPath}" "${script}" && echo next`, [], { shell: true });
    const lost = pool.run('true', { timeoutMs: 20_000, maxBytes: 1_000 }).catch((err: unknown) => err);
    try {
      await vi.waitFor(() => expect(pidOf()).toBeGreaterThan(0), 10_000);
      expect(isRunning(pidOf())).toBe(true);
      pool.dispose();
      await vi.waitFor(() => expect(isRunning(pidOf())).toBe(false), 5_000);
      expect(await lost).toBeInstanceOf(ConnectionLostError);
    } finally {
      pool.dispose();
      if (pidOf() && isRunning(pidOf())) process.kill(pidOf());
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  });
});

describe('sshArgs', () => {
  it('never asks, never forwards ports, and keeps an alias from being an option', () => {
    const args = sshArgs('box');
    expect(args).toEqual(expect.arrayContaining(['BatchMode=yes', 'ClearAllForwardings=yes', 'RemoteCommand=none']));
    expect(args.join(' ')).not.toMatch(/StrictHostKeyChecking|UserKnownHostsFile/);
    expect(args.slice(-3)).toEqual(['--', 'box', 'exec sh']);
  });
});

describe.skipIf(!sh)('a shell that never answers', () => {
  it.each([['UTF-8', 'no such distro'], ['UTF-16', 'n\\000o\\000']])('gives what came on stdout, in %s', async (encoding, output) => {
    const pool = new ShellPool(sh!, ['-c', `printf '${output}'; exit 1`]);
    const failure = await pool.run('true', { timeoutMs: 20_000, maxBytes: 1_000 }).catch((err: unknown) => err);
    pool.dispose();
    expect(failure).toBeInstanceOf(ConnectionLostError);
    expect(failure).toMatchObject({ stderr: '', stdout: encoding === 'UTF-16' ? 'no' : output, started: false });
  });
});

describe('sshEnv', () => {
  it("fills in what Windows' ssh fails without, and nothing elsewhere", () => {
    expect(sshEnv({ PATH: 'p' }, 'linux', '/home/a')).toEqual({ PATH: 'p' });
    expect(sshEnv({ PATH: 'p' }, 'win32', 'C:\\Users\\a')).toEqual({ PATH: 'p', USERPROFILE: 'C:\\Users\\a', ProgramData: 'C:\\ProgramData' });
    expect(sshEnv({ USERPROFILE: 'u', PROGRAMDATA: 'd' }, 'win32', 'h')).toEqual({ USERPROFILE: 'u', PROGRAMDATA: 'd' });
  });
});

it('does not join a connection the user keeps open, whose end it would not notice', () => {
  const args = sshArgs('web');
  expect(args[args.indexOf('ControlPath=none') - 1]).toBe('-o');
});
