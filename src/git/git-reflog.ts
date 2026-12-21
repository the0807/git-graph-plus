import { GitError } from './git-error';
import type { ReflogEntry } from './types';

/** The git access GitReflog needs, provided by GitService. */
export interface ReflogGitHost {
  exec(args: string[], options?: { stdin?: string }): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  /** A non-fatal failure the user should hear about (GitService.warn). */
  warn(what: string, err?: unknown): void;
}

/** A ref's reflog for the Reflog view, with entries no ref reaches marked dangling. */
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
        // Without it a branch named like a folder (`docs`) is ambiguous.
        '--',
      ]);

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
        try {
          const dangling = await this.danglingOf(entries.map(e => e.hash).filter(Boolean));
          for (const entry of entries) entry.dangling = dangling.has(entry.hash);
        } catch (err) {
          this.git.warn('reflog dangling detection failed', err);
        }
      }

      return { entries, hasMore };
    } catch (err) {
      // No commit yet: there is no reflog either. Any other failure is the
      // caller's to report, not an empty list.
      const unborn = ref === 'HEAD'
        && await this.git.exec(['rev-parse', '--verify', '--quiet', 'HEAD']).then(() => false, () => true);
      if (unborn) return { entries: [], hasMore: false };
      throw err;
    }
  }

  /**
   * Which of `hashes` no ref reaches (git's "dangling", reflogs aside): the
   * commits a reset, rebase or amend left behind. One `rev-list` from the
   * reflog commits that stops at everything the refs reach, so it walks only
   * the unreachable part. A commit gone from the repo is skipped.
   */
  private async danglingOf(hashes: string[]): Promise<Set<string>> {
    const unique = [...new Set(hashes)];
    if (unique.length === 0) return new Set();
    // Through --stdin: a long reflog would overflow Windows' command line.
    const out = await this.git.exec(['rev-list', '--ignore-missing', '--stdin', '--not', '--all'], { stdin: unique.join('\n') + '\n',
    });
    const wanted = new Set(unique);
    return new Set(out.split('\n').filter(h => wanted.has(h)));
  }
}
