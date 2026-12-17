import { existsSync } from 'fs';
import { readFile } from 'fs/promises';
import { join } from 'path';
import type { BisectState } from './types';

/** The git access GitBisect needs, provided by GitService. */
export interface BisectGitHost {
  exec(args: string[]): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  /** This worktree's own git dir (BISECT_START lives there). */
  gitDir(): string;
}

/**
 * The culprit recorded in `git bisect log` once the bisect has finished, or
 * null while it is still running. git < 2.56 writes
 * `# first bad commit: [<sha>] <subject>`; 2.56+ quotes the term
 * (`# first 'bad' commit: ...`), which is also how custom terms appear.
 */
export function parseBisectCulprit(log: string): { sha: string; subject: string } | null {
  const m = log.match(/^# first (?:'[^'\n]+'|\S+) commit: \[([0-9a-f]{7,64})\] ?(.*)$/m);
  return m ? { sha: m[1], subject: m[2] } : null;
}

/** `git bisect`: starting, marking commits and reading where it stands. */
export class GitBisect {
  constructor(private readonly git: BisectGitHost) {}

  async start(bad?: string, good?: string): Promise<void> {
    const args = ['bisect', 'start'];
    if (bad) { this.git.assertSafeRef(bad, 'bisect start'); args.push(bad); }
    if (good) { this.git.assertSafeRef(good, 'bisect start'); args.push(good); }
    await this.git.exec(args);
  }

  /**
   * The words this bisect marks commits with: `good`/`bad`, or the terms it
   * was started with (`--term-old`/`--term-new`, e.g. old/new), in which case
   * git refuses `bisect good` and names its refs `refs/bisect/<term>`. git
   * keeps them in BISECT_TERMS, the bad (new) term first.
   */
  private async terms(): Promise<{ good: string; bad: string }> {
    const raw = await readFile(join(this.git.gitDir(), 'BISECT_TERMS'), 'utf-8').catch(() => '');
    const [bad = '', good = ''] = raw.split('\n').map(l => l.trim());
    return bad && good ? { good, bad } : { good: 'good', bad: 'bad' };
  }

  /** Marks `ref` (HEAD when omitted) good or bad, in the bisect's own terms. */
  async mark(verdict: 'good' | 'bad', ref?: string): Promise<void> {
    const args = ['bisect', (await this.terms())[verdict]];
    if (ref) { this.git.assertSafeRef(ref, `bisect ${verdict}`); args.push(ref); }
    await this.git.exec(args);
  }

  /** Skips the commit under test. */
  async skip(): Promise<void> {
    await this.git.exec(['bisect', 'skip']);
  }

  /** Ends the bisect and returns to where it started. */
  async reset(): Promise<void> {
    await this.git.exec(['bisect', 'reset']);
  }

  /**
   * Where the bisect stands, read from the repository itself so a bisect
   * started, advanced or reset in a terminal shows the same way as one driven
   * from the UI. `null` when no bisect is in progress.
   */
  async status(): Promise<BisectState | null> {
    // Per-worktree state: BISECT_START lives in the worktree's own gitdir.
    if (!existsSync(join(this.git.gitDir(), 'BISECT_START'))) return null;

    // The log, the bisect refs and HEAD don't depend on each other.
    const [log, refsRaw, currentRaw, terms] = await Promise.all([
      this.git.exec(['bisect', 'log']).catch(() => ''),
      this.git.exec(['for-each-ref', '--format=%(refname)', 'refs/bisect/']),
      this.git.exec(['log', '-1', '--format=%H %s', 'HEAD', '--']),
      this.terms(),
    ]);
    const found = parseBisectCulprit(log);
    if (found) return { phase: 'found', culprit: found.sha, subject: found.subject };

    const refs = refsRaw.split('\n').filter(Boolean);
    const badRef = `refs/bisect/${terms.bad}`;
    const goods = refs.filter((r) => r.startsWith(`refs/bisect/${terms.good}-`));
    if (!refs.includes(badRef) || goods.length === 0) return { phase: 'waiting' };

    const vars = await this.git.exec(['rev-list', '--bisect-vars', badRef, '--not', ...goods, '--']);
    const current = currentRaw.trim();
    const space = current.indexOf(' ');
    return {
      phase: 'testing',
      current: space < 0 ? current : current.slice(0, space),
      subject: space < 0 ? '' : current.slice(space + 1),
      remaining: Number(vars.match(/^bisect_nr=(\d+)/m)?.[1] ?? 0),
      steps: Number(vars.match(/^bisect_steps=(\d+)/m)?.[1] ?? 0),
    };
  }
}
