import type { ForgeErrorKind, RunAttempt } from '../../../../src/pipelines/types';
import { requestFromHost, type HostRequest } from './host-request';

// Longer than the host's own limits.
const TIMEOUT_MS = 120_000;

/** How a run went the times before, read once somebody asks. */
export class RunAttempts {
  /** The last ones first; null until they are here. */
  earlier = $state.raw<readonly RunAttempt[] | null>(null);
  failed = $state<ForgeErrorKind | null>(null);
  private latest = 0;
  private request: HostRequest<unknown> | null = null;

  constructor(private readonly remote: string, private readonly runId: string) {}

  /** Read those before attempt `latest`, unless they are here. */
  load(latest: number): void {
    if (this.latest === latest && this.failed === null) return;
    this.cancel();
    this.latest = latest;
    this.earlier = null;
    this.failed = null;
    const request = requestFromHost('runAttempts', requestId => ({ type: 'getRunAttempts', payload: { requestId, remote: this.remote, runId: this.runId, latest } }), TIMEOUT_MS);
    this.request = request;
    request.promise.then(({ attempts, failed }) => {
      if (failed) this.failed = failed;
      else this.earlier = attempts;
    }, () => { this.failed = 'offline'; });
  }

  cancel(): void {
    this.request?.cancel();
  }
}
