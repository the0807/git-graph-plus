import type { ConflictPrediction } from '../git/types';
import { logWarning } from '../utils/log';
import type { ExtensionMessage } from '../utils/message-bus';

/** Checks whether an operation would conflict, for the modal that offers it. */
export class ConflictPredictions {
  /** Running conflict predictions by request id, so the webview can cancel one. */
  private readonly running = new Map<string, AbortController>();

  constructor(private readonly postMessage: (msg: ExtensionMessage) => void) {}

  /**
   * Answer a conflict prediction request. A prediction is advisory: when it
   * fails the modal says it could not check, instead of an error toast (or
   * no answer, which would leave the modal checking forever). A request the
   * webview cancelled (its modal closed) gets no answer.
   */
  async answer(
    requestId: string | undefined,
    predict: (signal: AbortSignal) => Promise<ConflictPrediction>,
  ): Promise<void> {
    const abort = new AbortController();
    if (requestId) this.running.set(requestId, abort);
    let result: ConflictPrediction;
    try {
      result = await predict(abort.signal);
    } catch (err) {
      logWarning('conflict prediction failed', err);
      result = { hasConflict: false, files: [], unknown: true };
    } finally {
      if (requestId) this.running.delete(requestId);
    }
    if (abort.signal.aborted) return;
    this.postMessage({ type: 'conflictPrediction', payload: { ...result, requestId } });
  }

  /** Stop a running conflict prediction: the modal that asked has closed. */
  cancel(requestId: string): void {
    this.running.get(requestId)?.abort();
  }

  cancelAll(): void {
    for (const abort of this.running.values()) abort.abort();
  }
}
