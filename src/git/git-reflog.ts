import { GitError } from './git-error';
import type { ReflogEntry } from './types';

/** The git access GitReflog needs, provided by GitService. */
export interface ReflogGitHost {
  exec(args: string[], options?: { silent?: boolean; stdin?: string }): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  /** A non-fatal failure the user should hear about (GitService.warn). */
  warn(what: string, err?: unknown): void;
}

/** A ref's reflog for the Reflog view, with entries whose commit is gone marked dangling. */
export class GitReflog {
  constructor(private readonly git: ReflogGitHost) {}

  async read(limit = 200, ref = 'HEAD'): Promise<{ entries: ReflogEntry[]; hasMore: boolean }> {
    // Both come from the webview: `reflog show` takes log options, so a ref
    // like `--output=<file>` would otherwise write a file.
    this.git.assertSafeRef(ref, 'reflog show');
    if (!Number.isInteger(limit) || limit < 1) throw new GitError('Invalid reflog limit', null, []);
    const SEP = '\x1f';
    try {
      const out = await this.git.exec([
        'reflog', 'show', ref,
        `--format=%H${SEP}%h${SEP}%gd${SEP}%gs`,
        `--date=iso`,
        `-n`, String(limit + 1),
      ], { silent: true });

      const refName = ref === 'HEAD' ? 'HEAD' : ref.replace(/^refs\/(heads|remotes)\//, '');
      const allLines = out.trim().split('\n').filter(Boolean);
      const hasMore = allLines.length > limit;
      const lines = hasMore ? allLines.slice(0, limit) : allLines;

      const entries = lines.map((line, i) => {
        const parts = line.split(SEP);
        // %gd with --date=iso gives "HEAD@{2026-05-02 10:00:00 +0900}" — extract the date inside {}
        const rawSelector = parts[2] ?? '';
        const dateMatch = rawSelector.match(/\{([^}]+)\}/);
        return {
          hash:      parts[0] ?? '',
          shortHash: parts[1] ?? '',
          selector:  `${refName}@{${i}}`,
          message:   parts[3] ?? '',
          date:      dateMatch ? dateMatch[1] : '',
          dangling:  false,
        };
      });

      if (entries.length > 0) {
        // Probe the exact reflog hashes with `cat-file --batch-check` instead
        // of walking the 5000 newest reachable commits. The old cap caused
        // false-positive dangling flags on any repo larger than 5000 commits.
        // cat-file emits "<hash> missing" for objects that no longer exist
        // and "<hash> <type> <size>" for ones that do, so we treat the
        // entry as dangling only when explicitly reported missing.
        const uniqueHashes = Array.from(new Set(entries.map(e => e.hash).filter(Boolean)));
        if (uniqueHashes.length > 0) {
          try {
            const out = await this.git.exec(['cat-file', '--batch-check'], {
              silent: true,
              stdin: uniqueHashes.join('\n') + '\n',
            });
            const missing = new Set<string>();
            for (const line of out.split('\n')) {
              const m = line.match(/^([0-9a-f]+)\s+missing\b/);
              if (m) missing.add(m[1]);
            }
            for (const entry of entries) {
              entry.dangling = missing.has(entry.hash);
            }
          } catch (err) {
            this.git.warn('reflog dangling detection failed', err);
          }
        }
      }

      return { entries, hasMore };
    } catch (err) {
      // Surface real failures so the user sees that the reflog tab didn't load
      // for a reason (bad ref, permission, missing HEAD), not just an empty list.
      this.git.warn('failed to get reflog', err);
      return { entries: [], hasMore: false };
    }
  }
}
