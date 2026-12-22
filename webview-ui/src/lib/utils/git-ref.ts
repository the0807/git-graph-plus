import type { I18nKey } from '../i18n/en';
import { shortHash } from './hash-abbrev.svelte';
import { isFullHash, isHashLike } from '../../../../src/git/commit-hash';
import { shortRefName } from '../../../../src/git/ref-names';

/** True when `ref` looks like an (abbreviated or full) commit hash, SHA-1 or
 *  SHA-256. Used to pick a commit vs branch icon for a ref pill. */
export function isCommitHash(ref: string): boolean {
  return isHashLike(ref);
}

/** How a ref is shown: a full hash abbreviated like git's %h, a full ref by
 *  its short name, anything else as it is. */
export function shortenRef(ref: string): string {
  return isFullHash(ref) ? shortHash(ref) : shortRefName(ref);
}

/**
 * Validate a git ref name (branch, tag) against git's check-ref-format rules.
 * Returns null if valid, or an error key (i18n) if invalid.
 *
 * Rules enforced (subset of `git check-ref-format` that catches the common mistakes):
 *  - Non-empty
 *  - No ASCII control chars or DEL
 *  - No whitespace
 *  - No `^ ~ : ? * [ \`
 *  - No `..`, no `@{`
 *  - Cannot start with `-` or `.`, cannot end with `.` or `/`
 *  - Cannot end with `.lock`
 *  - Cannot be exactly `@`
 *  - Per slash-separated component: non-empty, cannot start with `.`, cannot end with `.lock`
 */
export function validateGitRefName(name: string): I18nKey | null {
  if (!name || name.length === 0) { return 'gitRef.empty'; }
  if (name === '@') { return 'gitRef.atOnly'; }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f\s]/.test(name)) { return 'gitRef.whitespaceOrControl'; }
  if (/[\^~:?*[\\]/.test(name)) { return 'gitRef.forbiddenChars'; }
  if (name.includes('..') || name.includes('@{')) { return 'gitRef.forbiddenSequence'; }
  if (name.startsWith('-') || name.startsWith('.') || name.startsWith('/')) { return 'gitRef.badStart'; }
  if (name.endsWith('.') || name.endsWith('/') || name.endsWith('.lock')) { return 'gitRef.badEnd'; }
  // Per-component checks: git rejects empty components (//), component starting
  // with `.` (foo/.bar) or ending with .lock (foo.lock/bar).
  for (const part of name.split('/')) {
    if (part.length === 0) { return 'gitRef.badEnd'; }
    if (part.startsWith('.')) { return 'gitRef.badStart'; }
    if (part.endsWith('.lock')) { return 'gitRef.badEnd'; }
  }
  return null;
}
