import { GitError } from './git-error';
import { isHashLike } from './commit-hash';
import { unescapeGitPath } from './diff-parser';
import type { ConflictPrediction } from './types';
import { logWarning } from '../utils/log';

const UNKNOWN_PREDICTION: ConflictPrediction = { hasConflict: false, files: [], unknown: true };

/** How long a rebase or cherry-pick replay may run before it gives up and
 *  reports "could not check": it probes one commit at a time, so a long
 *  branch would otherwise keep the modal waiting. */
export const PREDICTION_BUDGET_MS = 30_000;
/** The most one merge-tree probe may take. */
const PROBE_TIMEOUT_MS = 15_000;

export interface PredictOptions {
  /** Aborted when the modal that asked closes: the replay stops at the next commit. */
  signal?: AbortSignal;
}

/** The git access ConflictPredictor needs, provided by GitService. */
export interface PredictorGitHost {
  exec(args: string[], options?: { timeout?: number }): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
}

/**
 * Predicts whether a merge, rebase or cherry-pick would conflict, without
 * touching the working tree, by running `git merge-tree --write-tree`.
 */
export class ConflictPredictor {
  /** Whether git accepts `merge-tree --merge-base` (2.40+); null = not probed yet. */
  private mergeBaseSupported: boolean | null = null;
  /** Whether merge-tree takes a bare tree as a side (2.45+); before, only a commit. */
  private treeSideSupported = true;

  constructor(private readonly git: PredictorGitHost) {}

  async predictMerge(ours: string, theirs: string, mergeBase?: string): Promise<ConflictPrediction> {
    this.git.assertSafeRef(ours, 'merge-tree');
    this.git.assertSafeRef(theirs, 'merge-tree');
    if (mergeBase) this.git.assertSafeRef(mergeBase, 'merge-tree');

    if (mergeBase && this.mergeBaseSupported !== false) {
      const result = await this.mergeTreeCheck(ours, theirs, mergeBase);
      if (result.kind === 'ok') {
        this.mergeBaseSupported = true;
        return { hasConflict: result.value.hasConflict, files: result.value.files };
      }
      if (result.kind === 'unknown-option') {
        // Old git (<2.40) — permanently fall back to the no-mergeBase form
        // for the lifetime of this service.
        this.mergeBaseSupported = false;
      }
      // For 'error' (bad ref / missing object / timeout) leave the flag
      // alone and let the no-mergeBase fallback try; one transient failure
      // must not disable per-commit isolation forever.
    }
    const fallback = await this.mergeTreeCheck(ours, theirs);
    return fallback.kind === 'ok'
      ? { hasConflict: fallback.value.hasConflict, files: fallback.value.files }
      : UNKNOWN_PREDICTION;
  }

  async predictRebase(branch: string, onto: string, options: PredictOptions = {}): Promise<ConflictPrediction> {
    const deadline = Date.now() + PREDICTION_BUDGET_MS;
    this.git.assertSafeRef(branch, 'merge-tree');
    this.git.assertSafeRef(onto, 'merge-tree');

    // Unrelated histories have no merge base: probe the two tips as a whole.
    // `git rebase` replays such a branch without complaint, but merge-tree
    // refuses unrelated histories unless told to allow them.
    try {
      await this.git.exec(['merge-base', onto, branch]);
    } catch {
      const r = await this.mergeTreeCheck(onto, branch, undefined, PROBE_TIMEOUT_MS, true);
      return r.kind === 'ok' ? { hasConflict: r.value.hasConflict, files: r.value.files } : UNKNOWN_PREDICTION;
    }

    // The commits `git rebase` itself replays: merges are dropped (the branch
    // is linearized) and commits whose patch is already in `onto` are skipped.
    let commitList: string[];
    try {
      commitList = (await this.git.exec([
        'log', '--format=%H', '--reverse', '--topo-order', '--no-merges', '--cherry-pick', '--right-only',
        `${onto}...${branch}`,
      ]))
        .split('\n').filter(Boolean);
    } catch {
      const r = await this.mergeTreeCheck(onto, branch);
      return r.kind === 'ok' ? { hasConflict: r.value.hasConflict, files: r.value.files } : UNKNOWN_PREDICTION;
    }

    if (commitList.length === 0) return { hasConflict: false, files: [] };
    return this.predictSequential(onto, commitList, deadline, options.signal);
  }

  /**
   * Predicts conflicts for cherry-picking `commits` (oldest→newest) onto HEAD,
   * replaying them in order the way `git cherry-pick a b c` applies them, so a
   * commit that builds on an earlier selected one isn't flagged.
   */
  async predictCherryPick(commits: string[], options: PredictOptions = {}): Promise<ConflictPrediction> {
    for (const c of commits) this.git.assertSafeRef(c, 'merge-tree');
    if (commits.length === 0) return { hasConflict: false, files: [] };
    return this.predictSequential('HEAD', commits, Date.now() + PREDICTION_BUDGET_MS, options.signal);
  }

  /** Replays `commits` onto `onto` one by one with merge-tree and reports the
   *  first conflicting commit's files. Shared by rebase and cherry-pick.
   *  Past `deadline` it reports "could not check" rather than a verdict on
   *  only part of the commits. */
  private async predictSequential(
    onto: string, commits: string[], deadline: number, signal?: AbortSignal,
  ): Promise<ConflictPrediction> {
    // Replay each commit sequentially onto an accumulating tree, mirroring how
    // a real rebase applies commits one after another. The key is *chaining*:
    // merge-tree --write-tree prints the merged tree OID, which we feed as the
    // `ours` of the next probe. That lets a commit see the files introduced by
    // earlier commits on the same branch. Probing every commit against the
    // original `onto` (the previous implementation) produced phantom conflicts
    // for the common "add a file in one commit, edit it in the next" pattern —
    // the editing commit looked like a modify/delete against an `onto` that
    // never had the file. Like a real rebase, we stop at the first conflicting
    // commit: once a step conflicts there is no resolved tree to chain from, so
    // we report that commit's files and surface the conflict.
    const outOfTime = (checked: number): ConflictPrediction => {
      logWarning(`conflict prediction gave up after ${PREDICTION_BUDGET_MS / 1000}s: checked ${checked} of ${commits.length} commits`);
      return UNKNOWN_PREDICTION;
    };
    const probeTimeout = () => Math.min(PROBE_TIMEOUT_MS, deadline - Date.now());

    let ours = onto;
    let oursIsTree = false;
    for (const [i, commit] of commits.entries()) {
      // Nobody waits for an aborted answer: stop without probing further.
      if (signal?.aborted) return UNKNOWN_PREDICTION;
      if (probeTimeout() <= 0) return outOfTime(i);
      if (this.mergeBaseSupported !== false) {
        let result = await this.mergeTreeCheck(ours, commit, `${commit}^`, probeTimeout());
        if (result.kind === 'error' && oursIsTree && probeTimeout() > 0) {
          const wrapped = await this.commitOf(ours);
          if (wrapped) {
            ours = wrapped;
            oursIsTree = false;
            result = await this.mergeTreeCheck(ours, commit, `${commit}^`, Math.max(1, probeTimeout()));
            if (result.kind === 'ok') this.treeSideSupported = false;
          }
        }
        if (result.kind === 'unknown-option') {
          // Old git (<2.40): no --merge-base, so the isolation/chaining form
          // is unavailable. Switch to the cumulative fallback for good.
          this.mergeBaseSupported = false;
        } else if (result.kind === 'ok') {
          this.mergeBaseSupported = true;
          if (result.value.hasConflict) {
            return { hasConflict: true, files: result.value.files };
          }
          if (result.value.tree) {
            const wrapped = this.treeSideSupported ? null : await this.commitOf(result.value.tree);
            ours = wrapped ?? result.value.tree;
            oursIsTree = wrapped === null;
            continue;
          }
          // No tree OID to chain (unexpected on 2.40+) — fall through to the
          // cumulative probe so we don't silently skip this commit.
        }
        // 'error': fall through to the cumulative fallback for this commit only.
      }
      // Old git / fallback: cumulative merge-base..commit diff against the
      // original `onto`. We can't chain trees here (a bare tree has no history
      // for git to derive a merge base from), so this keeps the legacy, over-
      // reporting behavior — acceptable for the rare pre-2.40 git.
      // A merge-base probe the deadline cut short lands here too.
      if (probeTimeout() <= 0) return outOfTime(i);
      const result = await this.mergeTreeCheck(onto, commit, undefined, probeTimeout());
      if (result.kind !== 'ok') {
        if (probeTimeout() <= 0) return outOfTime(i);
        // A commit git could not probe leaves the whole replay unverified.
        return UNKNOWN_PREDICTION;
      }
      if (result.value.hasConflict) {
        return { hasConflict: true, files: result.value.files };
      }
    }

    return { hasConflict: false, files: [] };
  }

  /** An unreferenced commit holding `tree`, for a git that refuses a bare
   *  tree; null when it can't be made. The identity is fixed: commit-tree
   *  fails without one, and nobody sees this commit. */
  private async commitOf(tree: string): Promise<string | null> {
    try {
      const args = ['-c', 'user.name=git-graph-plus', '-c', 'user.email=git-graph-plus@localhost', 'commit-tree', tree, '-m', 'conflict prediction'];
      return (await this.git.exec(args)).trim() || null;
    } catch (err) {
      logWarning('wrapping a merged tree in a commit failed', err);
      return null;
    }
  }

  /** Tagged result so callers can distinguish "old git doesn't accept
   *  --merge-base" (one-time capability probe, permanent fallback) from
   *  "this particular call failed with a bad ref / missing object"
   *  (transient, must not poison the capability flag). */
  private async mergeTreeCheck(
    ours: string, theirs: string, mergeBase?: string, timeout = PROBE_TIMEOUT_MS, allowUnrelated = false,
  ): Promise<
    | { kind: 'ok'; value: { hasConflict: boolean; files: string[]; tree?: string } }
    | { kind: 'unknown-option' }
    | { kind: 'error' }
  > {
    const args = mergeBase
      ? ['merge-tree', '--write-tree', `--merge-base=${mergeBase}`, ours, theirs]
      : ['merge-tree', '--write-tree', ...(allowUnrelated ? ['--allow-unrelated-histories'] : []), ours, theirs];

    // Run through exec() rather than a hand-rolled spawn so we inherit its
    // Buffer.concat (no UTF-8 split across chunks when reading conflicted
    // non-ASCII paths), core.quotePath=false (literal paths), extraEnv (proxy/
    // SSH), and memory cap. merge-tree exits non-zero on conflict/error, which
    // exec surfaces as a GitError carrying stdout/stderr/exitCode.
    let stdout: string;
    let stderr = '';
    let code: number | null = 0;
    try {
      stdout = await this.git.exec(args, { timeout });
    } catch (err) {
      if (!(err instanceof GitError)) return { kind: 'error' };
      stdout = err.stdout;
      stderr = err.stderr;
      code = err.exitCode;
    }

    // merge-tree --write-tree output (no -z) is:
    //   <tree OID>
    //   <conflicted file info>   (one "<mode> <oid> <stage>\t<path>" per
    //                             conflicted index entry; empty when clean)
    //   <blank line>
    //   <informational messages> ("CONFLICT (...)" prose, "Auto-merging …")
    const lines = stdout.split('\n');
    const firstLine = lines[0]?.trim();
    // The first line is the merged tree OID (present on both clean and
    // conflicted merges). Callers chain it as the `ours` of the next probe
    // to simulate a sequential rebase.
    const tree = firstLine && isHashLike(firstLine) ? firstLine : undefined;
    if (code === 0) {
      return { kind: 'ok', value: { hasConflict: false, files: [], tree } };
    }
    if (stderr.includes('unknown option') || stderr.includes('unrecognized argument')) {
      return { kind: 'unknown-option' };
    }
    // git merge-tree exits 1 on a real conflict (with the file-info section
    // populated) and ~128 on an error like a bad ref / missing object.
    // Treating every non-zero exit as conflict produced phantom
    // "0 conflicting files" banners; gate on real conflict output.
    //
    // Read the conflicting paths from the structured file-info section
    // rather than the prose "CONFLICT (...)" lines: the prose wording
    // varies by conflict type (content / modify-delete / rename / …), so
    // scraping it mis-parsed everything except plain content conflicts
    // (e.g. a modify/delete line yielded the commit hash, not the path).
    const files: string[] = [];
    const seen = new Set<string>();
    for (let i = 1; i < lines.length; i++) {
      if (lines[i] === '') break; // blank line terminates the file-info section
      const m = lines[i].match(/^[0-7]{6} [0-9a-f]+ [1-3]\t(.+)$/);
      // Without -z, git C-quotes a path holding a tab, quote, backslash or
      // newline (core.quotePath=false only spares non-ASCII).
      const file = m ? unescapeGitPath(m[1]) : null;
      if (file !== null && !seen.has(file)) { seen.add(file); files.push(file); }
    }
    const hasConflictMsg = stdout.includes('CONFLICT');
    if (code === 1 && (files.length > 0 || hasConflictMsg)) {
      // files may be empty if a conflict was signaled but left no index
      // entries (unusual) — still surface the conflict.
      return { kind: 'ok', value: { hasConflict: true, files, tree } };
    }
    // Anything else is a transient error (invalid ref, missing object, OOM).
    return { kind: 'error' };
  }
}
