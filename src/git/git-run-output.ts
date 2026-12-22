import { GitError } from './git-error';
import type { RepoGitRun } from './repo-host';
import { decodeContent } from './text-decoding';

/** Default max bytes per stdout/stderr stream for a single git invocation.
 *  Picked to comfortably hold large log/diff output (e.g. `git log --all`
 *  over a 100k-commit repo with --format flags is ~tens of MB) while still
 *  preventing a pathological --no-pager binary blob from eating the whole
 *  extension host. Callers can override per-invocation via `maxBufferBytes`. */
export const DEFAULT_MAX_BUFFER_BYTES = 256 * 1024 * 1024;

/** The stdout of a git command that ended, decoded; throws a GitError when it failed. */
export function gitOutput(
  args: string[],
  { code, stdout, stderr }: { code: number | null; stdout: Buffer; stderr: Buffer },
  { decode, fallbackEncoding }: Pick<RepoGitRun, 'decode' | 'fallbackEncoding'>,
): string {
  const text = decode === 'content'
    ? decodeContent(stdout, fallbackEncoding)
    : stdout.toString(decode === 'binary' ? 'latin1' : decode === 'base64' ? 'base64' : 'utf8');
  if (code !== 0) throw new GitError(stderr.toString(), code, args, text);
  return text;
}

export const timeoutError = (args: string[], timeoutMs: number) => new GitError(`Command timed out after ${timeoutMs}ms`, null, args);

// GitDiff knows a file too large to show by this text.
export const overflowError = (args: string[], stream: 'stdout' | 'stderr', maxBytes: number) => new GitError(
  `git ${args[0] ?? ''}: ${stream} exceeded ${maxBytes} bytes`, null, args,
);
