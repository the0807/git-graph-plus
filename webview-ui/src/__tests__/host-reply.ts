// Answer a request the component under test posted through requestFromHost:
// the reply carries the request's requestId, as the extension host's does.

type Posted = { type?: string; payload?: { requestId?: string } };

/** Reply to the latest `requestType` message with a `replyType` message. */
export function replyToLatest(requestType: string, replyType: string, payload: Record<string, unknown>): void {
  const request = [...globalThis.__postedMessages]
    .reverse()
    .map(m => m.data as Posted)
    .find(m => m.type === requestType);
  const requestId = request?.payload?.requestId;
  window.dispatchEvent(new MessageEvent('message', { data: { type: replyType, payload: { requestId, ...payload } } }));
}

/** Let a reply travel through the request's promise into component state. */
export const settle = () => new Promise(resolve => setTimeout(resolve, 0));
