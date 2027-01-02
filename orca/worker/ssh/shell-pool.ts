import { homedir } from 'os';
import { ConnectionLostError, RemoteOverflowError, RemoteShell, RemoteTimeoutError, type RemoteResult } from './remote-shell';

export interface RemoteRun { stdin?: string | Buffer; timeoutMs: number; maxBytes: number }

const MAX_SHELLS = 4;
const IDLE_MS = 300_000;
/** What a command has to end by itself before its connection is ended. */
const KILL_MS = 5_000;

/** For a server the user has connected to before: a question (a password, an
 *  unknown host key) makes it fail, as nobody could answer. */
export const sshArgs = (alias: string): string[] => [
  '-T',
  ...['BatchMode=yes', 'RemoteCommand=none', 'ClearAllForwardings=yes', 'ControlMaster=no', 'ControlPath=none', 'ConnectTimeout=15', 'ServerAliveInterval=15', 'ServerAliveCountMax=3']
    .flatMap(option => ['-o', option]),
  '--', alias, 'exec sh',
];

/** Orca starts the worker with few variables. On Windows, `ssh` ends without a
 *  word when it lacks the folder of its system-wide config. */
export function sshEnv(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): NodeJS.ProcessEnv {
  if (platform !== 'win32') return env;
  const names = new Set(Object.keys(env).map(name => name.toUpperCase()));
  const missing = Object.entries({ USERPROFILE: home, ProgramData: `${env.SystemDrive ?? 'C:'}\\ProgramData` })
    .filter(([name]) => !names.has(name.toUpperCase()));
  return { ...env, ...Object.fromEntries(missing) };
}

/**
 * Runs commands on a server over a few connections that stay open: making one
 * takes far longer than most git commands. A command that was running when its
 * connection dropped fails, and is never run again: it may have pushed.
 */
export class ShellPool {
  private readonly shells = new Set<RemoteShell>();
  private readonly idle = new Map<RemoteShell, ReturnType<typeof setTimeout>>();
  private readonly waiting: (() => void)[] = [];
  private disposed = false;
  private readonly max: number;
  private readonly idleMs: number;
  private readonly killMs: number;
  private readonly env: NodeJS.ProcessEnv;
  private readonly shell: boolean;

  constructor(
    private readonly command: string,
    private readonly args: string[],
    { max = MAX_SHELLS, idleMs = IDLE_MS, killMs = KILL_MS, env = sshEnv(process.env, process.platform, homedir()), shell = false }:
    { max?: number; idleMs?: number; killMs?: number; env?: NodeJS.ProcessEnv; shell?: boolean } = {},
  ) {
    this.max = max;
    this.idleMs = idleMs;
    this.killMs = killMs;
    this.env = env;
    this.shell = shell;
  }

  /** @throws {ConnectionLostError | RemoteTimeoutError | RemoteOverflowError} */
  async run(script: string, { stdin, timeoutMs, maxBytes }: RemoteRun): Promise<RemoteResult> {
    const shell = await this.take();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new RemoteTimeoutError(`Timed out after ${timeoutMs}ms`)), timeoutMs);
    });
    try {
      const result = await Promise.race([shell.run(script, stdin, maxBytes), timeout]);
      this.release(shell);
      return result;
    } catch (err) {
      if (err instanceof RemoteTimeoutError || err instanceof RemoteOverflowError) void this.stop(shell);
      else this.release(shell);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.idle.values()) clearTimeout(timer);
    this.idle.clear();
    for (const shell of this.shells) shell.end();
    for (const next of this.waiting.splice(0)) next();
  }

  private async take(): Promise<RemoteShell> {
    for (;;) {
      if (this.disposed) throw new ConnectionLostError('', false);
      const [free] = this.idle.keys();
      if (free) {
        clearTimeout(this.idle.get(free));
        this.idle.delete(free);
        if (!free.isClosed) return free;
      } else if (this.shells.size < this.max) {
        return this.connect();
      } else {
        await new Promise<void>(resolve => this.waiting.push(resolve));
      }
    }
  }

  private connect(): RemoteShell {
    const shell = new RemoteShell(this.command, this.args, this.env, this.shell);
    this.shells.add(shell);
    void shell.closed.then(() => this.forget(shell));
    return shell;
  }

  private forget(shell: RemoteShell): void {
    clearTimeout(this.idle.get(shell));
    this.idle.delete(shell);
    if (this.shells.delete(shell)) this.waiting.shift()?.();
  }

  private release(shell: RemoteShell): void {
    if (shell.isClosed || this.disposed) {
      this.forget(shell);
      return;
    }
    // More than the pool holds: it was opened to end a command.
    if (this.shells.size > this.max) {
      this.forget(shell);
      shell.end();
      return;
    }
    const timer = setTimeout(() => {
      this.forget(shell);
      shell.end();
    }, this.idleMs);
    timer.unref();
    this.idle.set(shell, timer);
    this.waiting.shift()?.();
  }

  /** End the command `shell` runs, or, when it doesn't end, the connection.
   *  Never rejects: the caller has its error already. */
  private async stop(shell: RemoteShell): Promise<void> {
    const deadline = new Promise<false>(resolve => { setTimeout(() => resolve(false), this.killMs).unref(); });
    const ended = (async () => {
      const pid = await shell.runningPid();
      if (pid === null) return shell.isRunning === false;
      // Its own connection can't: it waits for the command.
      const other = this.idle.size > 0 || this.shells.size < this.max ? await this.take() : this.connect();
      try {
        await other.run(`kill -TERM ${pid} 2>/dev/null`, undefined, 1_000);
      } finally {
        this.release(other);
      }
      await shell.done();
      return true;
    })().catch(() => false);
    if (await Promise.race([ended, deadline])) {
      this.release(shell);
    } else {
      this.forget(shell);
      shell.end();
    }
  }
}
