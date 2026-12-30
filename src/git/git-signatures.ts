import { mapSignatureStatus } from './git-parser';
import type { CommitSignature, SignatureStatus } from './types';
import { mapLimit } from '../utils/map-limit';
import { logWarning } from '../utils/log';

/** Max hashes per `git log --no-walk` call, keeping the command line well
 *  under Windows' length limit. */
const SIGNATURE_BATCH_SIZE = 100;
const SIGNATURE_CONCURRENCY = 3;

/** The git access GitSignatures needs, provided by GitService. */
export interface SignatureGitHost {
  exec(args: string[]): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  /** A non-fatal failure the user should hear about (GitService.warn). */
  warn(what: string, err?: unknown): void;
}

/** Commit signature verification: one commit in full, or the visible rows' statuses. */
export class GitSignatures {
  constructor(private readonly git: SignatureGitHost) {}

  /**
   * Verify a single commit's signature on demand (for the Commit Details
   * panel). Unlike the graph-wide setting, this only verifies one commit so it
   * is cheap regardless of repo size. Failures degrade to "no signature" rather
   * than throwing, so the panel never breaks on an unverifiable commit.
   */
  async ofCommit(hash: string): Promise<CommitSignature> {
    this.git.assertSafeRef(hash, 'getCommitSignature');
    try {
      const out = await this.git.exec(
        ['show', '--no-patch', '--format=%G?%x00%GS%x00%GK%x00%GG', hash],
      );
      const [code = '', signer = '', keyId = '', report = ''] = out.split('\x00');
      const sig: CommitSignature = { status: mapSignatureStatus(code, report) ?? 'none' };
      const signerTrimmed = signer.trim();
      const keyIdTrimmed = keyId.trim();
      if (signerTrimmed) sig.signer = signerTrimmed;
      if (keyIdTrimmed) sig.keyId = keyIdTrimmed;
      return sig;
    } catch (err) {
      this.git.warn('failed to get commit signature', err);
      return { status: 'none' };
    }
  }

  /**
   * Verify the signatures of specific commits (the graph's visible rows) in
   * batches. Only the given hashes are verified, so the cost is bounded by
   * what the user is looking at, not by repo size (issue #73). A failing batch
   * is logged and skipped: missing statuses just mean no icon.
   */
  async statuses(hashes: string[]): Promise<Record<string, SignatureStatus>> {
    const unique = [...new Set(hashes)];
    for (const h of unique) this.git.assertSafeRef(h, 'getSignatureStatuses');
    const result: Record<string, SignatureStatus> = {};
    const batches: string[][] = [];
    for (let i = 0; i < unique.length; i += SIGNATURE_BATCH_SIZE) {
      batches.push(unique.slice(i, i + SIGNATURE_BATCH_SIZE));
    }
    // GPG/SSH verification per commit is the real cost, so a few batches run at once.
    await mapLimit(batches, SIGNATURE_CONCURRENCY, async batch => {
      try {
        const out = await this.git.exec(
          // --ignore-missing: a hash gone from the repo (pruned reflog commit,
          // a stale request right after a repo switch) is skipped instead of
          // failing the whole batch with "bad object".
          ['log', '--no-walk=unsorted', '--ignore-missing', '--format=%x1e%H%x00%G?%x00%GG', ...batch],
        );
        // Not by line: %GG has several.
        for (const record of out.split('\x1e')) {
          const [hash, code = '', report = ''] = record.split('\x00');
          if (hash) result[hash] = mapSignatureStatus(code, report) ?? 'none';
        }
      } catch (err) {
        // Log only, not warn(): that surfaces an error toast, and a missing
        // status just means no icon. The webview retries on the next refresh.
        logWarning('failed to get signature statuses', err);
      }
    });
    return result;
  }
}
