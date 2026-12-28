import type { CommitRange } from '../../../lib/types';

/** The commit ranges the modals asked the host for, oldest first. */
export function rangeRequests(): CommitRange[] {
  return globalThis.__postedMessages.map(m => m.data as { type: string; payload: { range: CommitRange } })
    .filter(m => m.type === 'getCommitRange').map(m => m.payload.range);
}
