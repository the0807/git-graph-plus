import { withoutTagClashes } from './tag-clash';

/** Credential failures git reports for HTTP(S) remotes. VS Code's askpass can
 *  fix these, so a remote command that hits one is retried after the prompt. */
const CREDENTIAL_FAILURE_RE = /authentication failed|authentication required|could not read username|could not read password|terminal prompts disabled|invalid username or password|http basic: access denied/i;

/** SSH-key failures. Askpass can't resolve these, so they are not retried,
 *  but the UI still has useful SSH guidance for them. */
const SSH_FAILURE_RE = /permission denied.*publickey|host key verification failed|could not read from remote/i;

/** True for an HTTP(S) credential failure that a credential prompt can fix. */
export function isCredentialFailure(stderr: string): boolean {
  return CREDENTIAL_FAILURE_RE.test(stderr);
}

/** True for any authentication failure (credentials or SSH key), to decide
 *  whether to show the credential-help UI. */
export function isAuthFailure(stderr: string): boolean {
  return isCredentialFailure(stderr) || SSH_FAILURE_RE.test(stderr);
}

/** How git says a command stopped at a conflict it just hit: merge, rebase,
 *  cherry-pick, revert, stash apply and pull print `CONFLICT (...)` lines and
 *  a "resolve all conflicts" / "could not apply" hint, on stdout or stderr. */
const CONFLICT_STOP_RE = /^CONFLICT \(|automatic merge failed|could not apply|resolve all conflicts|after resolving the conflicts/im;

/** True when a failed command's output says it stopped at a new conflict,
 *  as opposed to failing for another reason while one was already there. */
export function stoppedAtConflict(stderr: string, stdout = ''): boolean {
  return CONFLICT_STOP_RE.test(stderr) || CONFLICT_STOP_RE.test(stdout);
}

/** True when git refused to merge as the branches have diverged (`--ff-only`). */
export function cannotFastForward(stderr: string): boolean {
  return /not possible to fast-forward/i.test(stderr);
}

/** Classify a remote URL's transport so the UI can show the right hint
 *  (SSH key vs HTTPS credential helper). */
export function transportFromRemoteUrl(url: string): 'ssh' | 'https' | 'unknown' {
  if (/^(ssh|git\+ssh|ssh\+git):\/\//i.test(url)) return 'ssh';
  if (/^https?:\/\//i.test(url)) return 'https';
  // git's scp-like form `[user@]host:path`: a colon before any slash, and no
  // `://`. A one-letter host is a Windows drive (`C:\repo`), a local path.
  const colon = url.indexOf(':');
  const slash = url.search(/[\\/]/);
  if (colon > 1 && !url.includes('://') && (slash === -1 || colon < slash)) return 'ssh';
  return 'unknown';
}

/** Join up to three message fragments, summarising any overflow. Mirrors the
 *  file-list truncation so long server output can't flood the error toast. */
function joinCapped(parts: string[]): string {
  return parts.length <= 3
    ? parts.join(' ')
    : `${parts.slice(0, 3).join(' ')} (+${parts.length - 3} more)`;
}

/** Transfer progress git writes to stderr during fetch/pull/push/clone
 *  (`--progress`), with or without the server's `remote:` prefix. It says
 *  nothing about why an operation failed. */
const PROGRESS_LINE_RE = /^(remote:\s*)?(Enumerating objects|Counting objects|Compressing objects|Finding sources|Total \d+ \(delta|Receiving objects|Resolving deltas|Writing objects|Delta compression|Unpacking objects|Updating files|Checking out files)\b/i;

export function formatGitError(output: string): string {
  const stderr = withoutTagClashes(output);
  // Progress output redraws one line with `\r`, so split on it too: otherwise a
  // whole progress run lands on a single line and masks the real error.
  // git pads `remote:` lines with trailing spaces; strip them so joined
  // messages stay clean.
  let rawLines = stderr.split(/\r\n|\r|\n/).map(l => l.replace(/\s+$/, ''));
  const actionableLines = rawLines.filter(l => l.trim() !== 'Using default branch names.' && !PROGRESS_LINE_RE.test(l));
  if (actionableLines.length > 0) rawLines = actionableLines;
  if (rawLines.every(l => l.length === 0)) return stderr.trim();

  // 1. Remote server error/fatal lines are most specific (e.g. GitHub rule
  //    violations). There are often several — the actionable cause is
  //    frequently on the *second* line — so surface them all, not just the first.
  const remoteErrors = rawLines
    .filter(l => /^remote:\s*(error|fatal):/i.test(l))
    .map(l => l.replace(/^remote:\s*(error|fatal):\s*/i, '').trim())
    .filter(l => l.length > 0);
  if (remoteErrors.length > 0) {
    return joinCapped(remoteErrors);
  }

  // The parenthetical reason on a ref-update rejection is the most concise
  // cause, e.g. `! [rejected] main -> main (fetch first)` or
  // `! [remote rejected] main -> main (pre-receive hook declined)`.
  const rejectionLine = rawLines.find(l => /^\s*!\s*\[(?:remote )?rejected\]/i.test(l));
  const rejectionReason = rejectionLine?.match(/\(([^)]*)\)\s*$/)?.[1];

  // 2. Plain `remote:` messages (no error/fatal keyword) carry the
  //    human-readable reason for hook declines and push-protection blocks.
  const remoteMsgs = rawLines
    .filter(l => /^remote:/i.test(l))
    .map(l => l.replace(/^remote:\s?/i, '').trim())
    .filter(l => l.length > 0);
  if (remoteMsgs.length > 0) {
    const shown = joinCapped(remoteMsgs);
    return rejectionReason ? `${shown} (${rejectionReason})` : shown;
  }

  // 3. No server message, but the push/fetch was rejected — the generic
  //    "failed to push some refs" line says nothing about *why*, so surface the
  //    rejection line itself (e.g. `[rejected] main -> main (fetch first)`).
  if (rejectionLine) {
    return rejectionLine.trim().replace(/^!\s*/, '').replace(/\]\s+/, '] ');
  }

  // 4. The first error/fatal line, else a warning: git also warns about what
  //    didn't stop it (an ambiguous name, line endings) before the real error.
  const errorIdx = rawLines.findIndex(l => /^(error|fatal):/i.test(l));
  const firstErrorIdx = errorIdx !== -1 ? errorIdx : rawLines.findIndex(l => /^warning:/i.test(l));
  if (firstErrorIdx === -1) {
    const fallback = rawLines.find(l => l.trim() && !/^hint:/i.test(l));
    return (fallback ?? rawLines[0]).trim();
  }

  const mainMessage = rawLines[firstErrorIdx].replace(/^(error|fatal|warning):\s*/i, '').trim();

  // Collect tab-indented file lines immediately following the error
  const files: string[] = [];
  for (let i = firstErrorIdx + 1; i < rawLines.length; i++) {
    if (/^(\t| {4})/.test(rawLines[i])) {
      files.push(rawLines[i].trim());
    } else {
      break;
    }
  }

  if (files.length === 0) return mainMessage;

  const fileList = files.length <= 3
    ? files.join(', ')
    : `${files.slice(0, 3).join(', ')} (+${files.length - 3} more)`;

  return `${mainMessage}\n${fileList}`;
}
