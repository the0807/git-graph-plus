import { spawn } from 'child_process';
import { bufferStream, BufferOverflowError } from '../utils/buffer-stream';
import { getGitBinaryPath } from './git-binary';
import { GitError } from './git-error';
import type { ExecOptions } from './git-host';
import { decodeContent } from './text-decoding';

// Spawning git: the process, its environment, and turning its output into a
// string or a GitError. GitService.exec adds the defaults.

/** Default max bytes per stdout/stderr stream for a single git invocation.
 *  Picked to comfortably hold large log/diff output (e.g. `git log --all`
 *  over a 100k-commit repo with --format flags is ~tens of MB) while still
 *  preventing a pathological --no-pager binary blob from eating the whole
 *  extension host. Callers can override per-invocation via `maxBufferBytes`. */
const DEFAULT_MAX_BUFFER_BYTES = 256 * 1024 * 1024;

/** One git run: ExecOptions plus what GitService supplies. */
interface RunOptions extends Omit<ExecOptions, 'timeout' | 'env'> {
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  /** Decoder label for `decode: 'content'` text that isn't UTF-8; null = UTF-8 only. */
  fallbackEncoding: string | null;
}

/**
 * Environment for every git process. `GIT_OPTIONAL_LOCKS=0` stops read-only
 * commands (`git status` above all) from taking `index.lock` and rewriting
 * the index to refresh its stat cache. Without it each refresh's own
 * `git status` rewrote `.git/index`, the file watcher saw that as a new
 * working-tree change and ran a second, redundant refresh after every save,
 * and a concurrent `git` in the user's terminal could hit `index.lock exists`.
 * Commands that write the index still lock it as usual.
 */
export function gitEnv(extraEnv: Record<string, string>, extra?: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...extraEnv,
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    LC_ALL: 'C',
    GIT_MERGE_AUTOEDIT: 'no',
    GIT_EDITOR: 'true',
    EDITOR: 'true',
    ...extra,
  };
}

/**
 * The argv git is spawned with. Forces literal UTF-8 pathnames in every
 * command's output: with the default core.quotePath=true, git dquote-escapes
 * non-ASCII paths (e.g. "\355\225\234.txt"), which left the file list
 * (status/name-status/ls-tree) showing escaped paths while the diff view
 * unescaped them, so clicking a non-ASCII (Korean, etc.) file opened no diff.
 *
 * Also turns off `log.showSignature`: with it set, every `git log`/`show`
 * prints each commit's verification text to stdout ahead of our --format
 * record, which broke parsing (a phantom graph row, "Good" read as a parent
 * hash) and verified every commit in the graph (#73). Signatures are read
 * explicitly through `%G?` instead.
 *
 * And pins `i18n.logOutputEncoding`: git re-encodes commit messages and names
 * to it (or to `i18n.commitEncoding`), while all output is read as UTF-8.
 */
export function gitArgs(args: string[]): string[] {
  return ['-c', 'core.quotePath=false', '-c', 'log.showSignature=false', '-c', 'i18n.logOutputEncoding=UTF-8', ...args];
}

/**
 * Run one git command and resolve with its decoded stdout, or reject with a
 * GitError (non-zero exit, timeout, output past the buffer limit, or a
 * failed spawn).
 */
export function runGit(args: string[], run: RunOptions): Promise<string> {
  const timeoutMs = run.timeoutMs;
  const maxBytes = run.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;

  const spawnArgs = gitArgs(args);

  return new Promise((resolve, reject) => {
    const proc = spawn(getGitBinaryPath(), spawnArgs, {
      cwd: run.cwd,
      env: run.env,
      // No console window flashing up per git call on Windows.
      windowsHide: true,
    });

    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const killHard = () => {
      if (process.platform === 'win32' && proc.pid !== undefined) {
        // Killing git.exe alone would leave its helpers (git-remote-https,
        // ssh, a credential helper) running; /T takes the whole tree.
        const killer = spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        killer.on('error', () => { try { proc.kill(); } catch { /* already dead */ } });
        return;
      }
      try { proc.kill('SIGTERM'); } catch { /* already dead */ }
      killTimer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch { /* already dead */ } }, 5000);
      killTimer.unref();
    };

    // Several exit paths can race (timeout, buffer overflow, close, spawn
    // error). Guard so only the first settles the promise.
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      killHard();
      reject(new GitError(`Command timed out after ${timeoutMs}ms`, null, args));
    }, timeoutMs);

    if (run.stdin !== undefined) {
      // git may close stdin before consuming everything (e.g. it rejects a
      // patch early). The resulting EPIPE surfaces as a writable-stream
      // 'error' event; without a listener Node rethrows it as an
      // uncaughtException and takes down the extension host. The process
      // exit is handled by the 'close'/'error' handlers below, so swallow it.
      proc.stdin.on('error', () => { /* EPIPE on early git exit */ });
      proc.stdin.write(run.stdin);
      proc.stdin.end();
    } else {
      // Nothing to send: close stdin so a command that reads it gets EOF
      // instead of waiting out the timeout.
      proc.stdin.end();
    }

    // Bound stdout/stderr to prevent a pathological git invocation from
    // exhausting the extension host's memory. Overflow rejects immediately
    // and signals the process to terminate.
    const stdoutP = bufferStream(proc.stdout, maxBytes);
    const stderrP = bufferStream(proc.stderr, maxBytes);
    const onOverflow = (label: 'stdout' | 'stderr') => (err: unknown) => {
      if (!(err instanceof BufferOverflowError)) return;
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killHard();
      reject(new GitError(
        `git ${args[0] ?? ''}: ${label} exceeded ${err.limitBytes} bytes`,
        null,
        args,
      ));
    };
    stdoutP.catch(onOverflow('stdout'));
    stderrP.catch(onOverflow('stderr'));

    proc.on('close', (code) => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      // If overflow already rejected, these resolve to empty buffers via the
      // swallow below; the prior reject() wins.
      void Promise.all([
        stdoutP.catch(() => Buffer.alloc(0)),
        stderrP.catch(() => Buffer.alloc(0)),
      ]).then(([stdoutBuf, stderrBuf]) => {
        // A timeout or overflow may have already settled while we awaited the
        // buffers; if so, don't resolve a second time.
        if (settled) return;
        settled = true;
        // `settled` is already set, so a throw while decoding must still
        // reject here or the caller would wait forever.
        try {
          const stdout = run.decode === 'content'
            ? decodeContent(stdoutBuf, run.fallbackEncoding)
            : stdoutBuf.toString(run.decode === 'binary' ? 'latin1' : run.decode === 'base64' ? 'base64' : 'utf8');
          if (code === 0) {
            resolve(stdout);
          } else {
            reject(new GitError(stderrBuf.toString(), code, args, stdout));
          }
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });

    proc.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new GitError(err.message, null, args));
    });
  });
}
