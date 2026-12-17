// Reading the bisect banner's message (GitBisect.status() on the extension
// side writes it the way `git bisect` prints it; git runs with LC_ALL=C).

/** git < 2.56 prints "is the first bad commit"; 2.56+ quotes the term
 *  ("is the first 'bad' commit"), as it does for custom terms. */
const FIRST_BAD = /is the first (?:'[^'\n]+'|\S+) commit/;

/** Whether the bisect has found its culprit. */
export function isBisectFinished(message: string): boolean {
  return FIRST_BAD.test(message);
}

/** The commit being tested (`[<hash>] <subject>`), or null. */
export function bisectCurrentHash(message: string): string | null {
  return /\[([0-9a-f]{7,64})\]/.exec(message)?.[1] ?? null;
}

/** The culprit's hash once the bisect has finished, or null. */
export function bisectCulpritHash(message: string): string | null {
  if (!isBisectFinished(message)) return null;
  return /^([0-9a-f]{7,64})/m.exec(message)?.[1] ?? null;
}
