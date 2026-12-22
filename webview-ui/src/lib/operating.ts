import type { ExtensionMessage, WebviewMessage } from '../../../src/utils/message-bus';

/** The toolbar action whose spinner is showing (its buttons wait for it). */
export type Operating = 'refresh' | 'fetch' | 'pull' | 'push';

/** The webview message that starts each action, as an error's `source` names it. */
const REQUEST: Record<Operating, WebviewMessage['type']> = { refresh: 'getLog', fetch: 'fetch', pull: 'pull', push: 'push' };

/**
 * Whether `msg` ends `op`. A refresh ends with any log it shows: its own
 * `logData`, or the `fullRefresh` of a watcher refresh that superseded it
 * (the superseded `getLog` posts nothing). The others end with their own
 * `operationComplete`, so another action finishing (a copy) leaves the
 * spinner up. A failure ends it: its error, or the conflict or not-a-repo
 * notice the host sends instead of one; an error from another request does
 * not.
 */
export function endsOperating(op: Operating, msg: ExtensionMessage): boolean {
  switch (msg.type) {
    case 'error':
      return !msg.payload.source || msg.payload.source === REQUEST[op];
    case 'conflictData':
    case 'notGitRepo':
      return true;
    case 'logData':
    case 'fullRefresh':
      return op === 'refresh';
    case 'operationComplete':
      return msg.payload.operation === op;
    default:
      return false;
  }
}
