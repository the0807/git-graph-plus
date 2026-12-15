import { getVsCodeApi } from '../vscode-api';
import { onHostMessage } from './host-request';

/**
 * Ask the host for the uncommitted diff and report how many files are staged,
 * asking again after every repoChanged so the count follows `git add` made
 * elsewhere. Returns the function that stops watching.
 */
export function watchStagedCount(onCount: (count: number) => void): () => void {
  const request = () => getVsCodeApi().postMessage({ type: 'getUncommittedDiff' });
  const stop = onHostMessage((msg) => {
    if (msg.type === 'uncommittedDiffData') {
      onCount((msg.payload?.staged ?? []).length);
    } else if (msg.type === 'repoChanged') {
      request();
    }
  });
  request();
  return stop;
}
