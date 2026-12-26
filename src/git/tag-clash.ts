/** A fetch leaves alone a local tag that the remote has on another object. */
const TAG_CLASH_RE = /^\s*!\s*\[rejected\]\s+(\S+)\s.*\(would clobber existing tag\)\s*$/;
/** What `git fetch --all` adds for each remote that failed, one after another
 *  or with `fetch.parallel`. It doesn't say why. */
const REMOTE_FAILED_RE = /^(?:error: )?could not fetch /i;
const FAILURE_RE = /^(?:fatal|error):|^\s*!\s*\[/i;

/** Splits a failed fetch's stderr into the tags it left alone and whether
 *  anything else went wrong. */
export function readTagClashes(stderr: string): { tags: string[]; onlyClashes: boolean } {
  const tags = new Set<string>();
  let otherFailure = false;
  // Each remote's output ends in its "could not fetch" line, so one without a
  // clash before it failed for a reason git may not have marked as an error.
  let clashed = false;
  for (const line of stderr.split(/\r\n|\r|\n/)) {
    const tag = TAG_CLASH_RE.exec(line)?.[1];
    if (tag) {
      tags.add(tag);
      clashed = true;
    } else if (REMOTE_FAILED_RE.test(line)) {
      if (!clashed) otherFailure = true;
      clashed = false;
    } else if (FAILURE_RE.test(line)) {
      otherFailure = true;
    }
  }
  return { tags: [...tags], onlyClashes: tags.size > 0 && !otherFailure };
}

/** The stderr of a fetch that failed for another reason too, without the lines
 *  about the tags it left alone, which would hide that reason. */
export function withoutTagClashes(stderr: string): string {
  const { tags, onlyClashes } = readTagClashes(stderr);
  if (tags.length === 0 || onlyClashes) return stderr;
  return stderr.split(/\r\n|\r|\n/).filter(line => !TAG_CLASH_RE.test(line) && !REMOTE_FAILED_RE.test(line)).join('\n');
}
