import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'child_process';
import { randomBytes } from 'crypto';
import { win32 } from 'path';
import { MarkScanner } from './mark-scanner';

export interface RemoteResult { code: number; stdout: Buffer; stderr: Buffer }

/** The connection ended, or could not be made. */
export class ConnectionLostError extends Error {
  constructor(
    /** What `ssh` said. */
    readonly stderr: string,
    /** The command may have run, in part or whole: nobody knows. */
    readonly started: boolean,
    /** There is no `ssh` on this computer. */
    readonly notFound = false,
    /** What came on stdout before the shell answered: `wsl.exe` writes its
     *  errors there. */
    readonly stdout = '',
  ) {
    super(started ? 'The connection to the server was lost' : `Could not connect to the server. ${stderr}`.trim());
  }

  /** All that was said about it, as either can have the reason. */
  said(separator: string): string {
    return [this.stderr, this.stdout].map(said => said.trim()).filter(Boolean).join(separator);
  }
}
export class RemoteTimeoutError extends Error {}
export class RemoteOverflowError extends Error {
  constructor(readonly stream: 'stdout' | 'stderr') { super(`Too much output on ${stream}`); }
}

const MAX_NOTES = 4_000;
const LAST_OUTPUT_MS = 1_000;

/** Windows' own programs can write UTF-16. */
const decode = (bytes: Buffer) => bytes.toString(bytes.includes(0) ? 'utf16le' : 'utf8');

/** `base64 -d` is `-D` on older macOS. The folders are where git-lfs and
 *  git-flow often are, and what a shell without a login doesn't look in. */
const SETUP = `if [ "$(printf eA== | base64 -d 2>/dev/null)" = x ]; then ggp_b64() { base64 -d; }
elif [ "$(printf eA== | base64 -D 2>/dev/null)" = x ]; then ggp_b64() { base64 -D; }
else ggp_b64() { openssl base64 -d; }
fi
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"
export PATH
`;

const isWindows = process.platform === 'win32';

/** Ends this computer's shell that runs a command line, with all it started:
 *  a program can go on when its stdin closes. Elsewhere than on Windows the
 *  shell has to lead a process group. */
function endCommandLine(pid: number): void {
  if (isWindows) {
    // Waited for: Orca can stop the worker next, and `taskkill` with it.
    const taskkill = win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    spawnSync(taskkill, ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', timeout: 5_000, windowsHide: true });
    return;
  }
  try {
    process.kill(-pid);
  } catch { /* all ended by themselves */ }
}

interface Job {
  written: boolean;
  /** Of the command on the server, once it says so. */
  pid: string | null;
  onPid: (() => void) | null;
  out(chunk: Buffer): void;
  err(chunk: Buffer): void;
  /** The connection ended: the last output is what was said about it. */
  flush(): void;
  fail(error: Error): void;
  readonly ended: Promise<void>;
}

/** One connection to a shell, which runs one command at a time. */
export class RemoteShell {
  private readonly process: ChildProcessWithoutNullStreams;
  private job: Job | null = null;
  /** What came on stderr outside a command: `ssh`'s own messages. */
  private notes = '';
  private greeting = Buffer.alloc(0);
  private connected = false;
  private lost: ConnectionLostError | null = null;
  private readonly ready: Promise<void>;
  readonly closed: Promise<void>;

  /** @param shell Whether `command` is a line for this computer's own shell. */
  constructor(command: string, args: string[], env: NodeJS.ProcessEnv, private readonly shell = false) {
    this.process = spawn(command, args, { env, shell, detached: shell && !isWindows, windowsHide: true });
    const { stdin, stdout, stderr } = this.process;
    stdin.on('error', () => { /* the close says it */ });
    stdout.on('data', (chunk: Buffer) => this.job?.out(chunk));
    stderr.on('data', (chunk: Buffer) => {
      if (this.job) this.job.err(chunk);
      else this.note(chunk);
    });
    this.closed = new Promise(resolve => {
      const end = (notFound: boolean) => {
        this.job?.flush();
        this.lost ??= new ConnectionLostError(this.notes, this.job?.written ?? false, notFound,
          // Once connected it is only how the server greets.
          this.connected ? '' : decode(this.greeting));
        this.job?.fail(this.lost);
        resolve();
      };
      this.process.on('error', err => end((err as NodeJS.ErrnoException).code === 'ENOENT'));
      this.process.on('close', () => end(false));
    });
    if (shell) this.process.on('exit', () => this.endLeftovers());
    // What the server's startup files print comes before its answer.
    this.ready = this.execute(mark => `${SETUP}printf '%s B\\n%s 0\\n' ${mark} ${mark}\nprintf '%s B\\n%s E\\n' ${mark} ${mark} >&2\n`, Infinity)
      .then(() => { this.connected = true; });
    // Whoever runs a command hears of it.
    this.ready.catch(() => {});
  }

  get isClosed(): boolean {
    return this.lost !== null;
  }

  async run(script: string, stdin: string | Buffer | undefined, maxBytes: number): Promise<RemoteResult> {
    await this.ready;
    const body = Buffer.from(stdin ?? '').toString('base64').replace(/.{1,76}/g, '$&\n');
    // The command is a function first: shells stumble over a here-document
    // next to a compound command. In the background, so it can be ended.
    return this.execute(mark => `ggp_job() {
${script}
}
printf '%s B\\n' ${mark}
printf '%s B\\n' ${mark} >&2
${stdin === undefined ? 'ggp_job </dev/null &' : `ggp_b64 <<'${mark}' | ggp_job &\n${body}${mark}`}
ggp_p=$!
printf '%s P%s\\n' ${mark} "$ggp_p" >&2
wait "$ggp_p"
ggp_c=$?
printf '%s %s\\n' ${mark} "$ggp_c"
printf '%s E\\n' ${mark} >&2
`, maxBytes);
  }

  get isRunning(): boolean {
    return this.job !== null;
  }

  /** Resolves when the running command ended, or the connection. */
  done(): Promise<void> {
    const { job } = this;
    return job ? job.ended : Promise.resolve();
  }

  /** The process id of the running command, or null when it ended first. */
  runningPid(): Promise<string | null> {
    const { job } = this;
    if (!job || !this.connected) return Promise.resolve(null);
    if (job.pid) return Promise.resolve(job.pid);
    return new Promise(resolve => { job.onPid = () => resolve(job.pid); });
  }

  end(): void {
    if (this.lost) return;
    this.lost = new ConnectionLostError(this.notes, this.job?.written ?? false);
    // First: without the shell, nothing tells what it started.
    if (this.shell && this.process.pid !== undefined) endCommandLine(this.process.pid);
    this.process.stdin.destroy();
    this.process.kill();
  }

  /** The command line is over, but what it left in the background can hold the
   *  pipes: `close` would not come, and a running command would wait. */
  private endLeftovers(): void {
    // On Windows nothing tells whose they were any more.
    if (!isWindows && this.process.pid !== undefined) endCommandLine(this.process.pid);
    // By then what the line itself said has come.
    const timer = setTimeout(() => {
      this.process.stdout.destroy();
      this.process.stderr.destroy();
    }, LAST_OUTPUT_MS);
    void this.closed.then(() => clearTimeout(timer));
  }

  private note(chunk: Buffer): void {
    this.notes = (this.notes + chunk.toString()).slice(-MAX_NOTES);
  }

  private execute(script: (mark: string) => string, maxBytes: number): Promise<RemoteResult> {
    if (this.lost) return Promise.reject(new ConnectionLostError(this.lost.stderr, false, this.lost.notFound, this.lost.stdout));
    const mark = randomBytes(16).toString('hex');
    return new Promise((resolve, reject) => {
      const parts = { stdout: [] as Buffer[], stderr: [] as Buffer[] };
      const sizes = { stdout: 0, stderr: 0 };
      const begun = { stdout: false, stderr: false };
      let code: number | null = null;
      let errDone = false;
      let end = () => {};
      const ended = new Promise<void>(done => { end = done; });
      const add = (stream: 'stdout' | 'stderr', bytes: Buffer) => {
        // Before the start: from the startup files, or a leftover of the last command.
        if (!begun[stream]) {
          if (stream === 'stderr') this.note(bytes);
          else if (!this.connected) this.greeting = Buffer.concat([this.greeting, bytes]).subarray(0, MAX_NOTES);
          return;
        }
        sizes[stream] += bytes.length;
        if (sizes[stream] <= maxBytes) {
          parts[stream].push(bytes);
          return;
        }
        parts[stream] = [];
        reject(new RemoteOverflowError(stream));
      };
      const finish = () => {
        if (code === null || !errDone) return;
        this.job = null;
        job.onPid?.();
        end();
        resolve({ code, stdout: Buffer.concat(parts.stdout), stderr: Buffer.concat(parts.stderr) });
      };
      const out = new MarkScanner(mark, {
        data: bytes => add('stdout', bytes),
        mark: rest => {
          if (rest === 'B') begun.stdout = true;
          else code = Number(rest);
          finish();
        },
      });
      const err = new MarkScanner(mark, {
        data: bytes => add('stderr', bytes),
        mark: rest => {
          if (rest === 'B') begun.stderr = true;
          else if (rest === 'E') errDone = true;
          else {
            job.pid = rest.slice(1);
            job.onPid?.();
          }
          finish();
        },
      });
      const job: Job = {
        written: this.connected, pid: null, onPid: null, ended,
        out: chunk => out.push(chunk), err: chunk => err.push(chunk),
        flush: () => {
          out.end();
          err.end();
        },
        fail: error => {
          this.job = null;
          job.onPid?.();
          end();
          reject(error);
        },
      };
      this.job = job;
      this.process.stdin.write(script(mark));
    });
  }
}
