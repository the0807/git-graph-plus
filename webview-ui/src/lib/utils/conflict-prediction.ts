import { getVsCodeApi, type WebviewMessage } from '../vscode-api';
import type { ConflictPrediction } from '../types';
import { requestFromHost } from './host-request';

export type { ConflictPrediction };

/**
 * Safety net only: the host always answers a prediction, with `unknown` when
 * git fails or times out (gitGraphPlus.timeout). This covers a reply that
 * never arrives, and it reports "could not check", never "no conflict".
 */
export const CONFLICT_PREDICTION_TIMEOUT_MS = 2 * 60_000;

/**
 * Ask the host whether an operation would conflict and report the answer.
 * Returns a cancel function for the component's cleanup, which also tells the
 * host to stop a prediction still running (a long rebase replays commit by
 * commit).
 */
export function predictConflicts(
  build: (requestId: string) => WebviewMessage,
  onResult: (prediction: ConflictPrediction) => void,
): () => void {
  let requestId = '';
  let settled = false;
  const req = requestFromHost('conflictPrediction', id => { requestId = id; return build(id); }, CONFLICT_PREDICTION_TIMEOUT_MS);
  req.promise.then(
    ({ hasConflict, files, unknown }) => { settled = true; onResult({ hasConflict, files, unknown }); },
    () => { settled = true; onResult({ hasConflict: false, files: [], unknown: true }); },
  );
  return () => {
    req.cancel();
    if (!settled) getVsCodeApi().postMessage({ type: 'cancelConflictPrediction', payload: { requestId } });
  };
}
