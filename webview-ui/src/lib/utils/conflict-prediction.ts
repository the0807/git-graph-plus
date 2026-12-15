import type { WebviewMessage } from '../vscode-api';
import { requestFromHost } from './host-request';

export interface ConflictPrediction {
  hasConflict: boolean;
  files: string[];
  truncated?: boolean;
}

/** How long a modal shows "checking for conflicts" before giving up. */
export const CONFLICT_PREDICTION_TIMEOUT_MS = 5000;

/**
 * Ask the host whether an operation would conflict and report the answer.
 * Without an answer in time (or on failure) it reports no conflict, so the
 * modal stops spinning and the user can still proceed. Returns a cancel
 * function for the component's cleanup.
 */
export function predictConflicts(
  build: (requestId: string) => WebviewMessage,
  onResult: (prediction: ConflictPrediction) => void,
): () => void {
  const req = requestFromHost('conflictPrediction', build, CONFLICT_PREDICTION_TIMEOUT_MS);
  req.promise.then(
    ({ hasConflict, files, truncated }) => onResult({ hasConflict, files, truncated }),
    () => onResult({ hasConflict: false, files: [] }),
  );
  return req.cancel;
}
