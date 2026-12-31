// Messages as the extension host sends them, typed against the protocol so a
// test payload can't miss a field the webview relies on (a branchData without
// its head once threw in the Toolbar after the tests had passed).
import type { ExtensionMessage, WebviewMessage } from '../lib/vscode-api';
import { LogSender } from '../../../src/utils/log-transfer';
import { tick } from 'svelte';

type HostType = ExtensionMessage['type'];

/** The payload of host message `T`, or undefined for one that has none. */
export type HostPayload<T extends HostType> =
  Extract<ExtensionMessage, { type: T }> extends { payload: infer P } ? P : undefined;

/** Deliver message `type` to the webview, as the host's postMessage does. */
export function postFromHost<T extends HostType>(
  type: T,
  ...payload: HostPayload<T> extends undefined ? [] : [HostPayload<T>]
): void {
  window.dispatchEvent(new MessageEvent('message', { data: new LogSender().pack({ type, payload: payload[0] } as ExtensionMessage) }));
}

type Posted = { type?: string; payload?: { requestId?: string } };

/** A reply's payload without the requestId, which replyToLatest fills in. */
type ReplyPayload<T extends HostType> = Omit<HostPayload<T> & object, 'requestId'>;

// Answer a request the component under test posted through requestFromHost:
// the reply carries the request's requestId, as the extension host's does.
/** Reply to the latest `requestType` message with a `replyType` message. */
export function replyToLatest<T extends HostType>(requestType: WebviewMessage['type'], replyType: T, payload: ReplyPayload<T>): void {
  const request = [...globalThis.__postedMessages]
    .reverse()
    .map(m => m.data as Posted)
    .find(m => m.type === requestType);
  // Without the request the reply would carry no requestId and be dropped,
  // and the test would time out somewhere unrelated instead of failing here.
  if (!request) throw new Error(`replyToLatest: no '${requestType}' request was posted`);
  const requestId = request.payload?.requestId;
  window.dispatchEvent(new MessageEvent('message', { data: { type: replyType, payload: { requestId, ...payload } } }));
}

/** Let a reply travel through the request's promise into component state. */
export const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** Answer every dirty-tree check posted so far, and let the answers land. */
export async function answerDirty(dirty: boolean): Promise<void> {
  const requests = globalThis.__postedMessages
    .map(m => m.data as Posted)
    .filter(m => m.type === 'checkDirty');
  for (const r of requests) postFromHost('dirtyState', { requestId: r.payload?.requestId, dirty });
  await settle();
  await tick();
}
