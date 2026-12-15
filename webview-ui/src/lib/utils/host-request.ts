import { getVsCodeApi, type ExtensionMessage, type WebviewMessage } from '../vscode-api';

/** Host messages that answer a request: their payload carries its requestId. */
type Reply = Extract<ExtensionMessage, { payload: { requestId?: string } }>;
type ReplyPayloads = { [M in Reply as M['type']]: M['payload'] };
type ResponseType = keyof ReplyPayloads;
export type ResponsePayload<T extends ResponseType> = ReplyPayloads[T];

export interface HostRequest<P> {
  /** Settles with the payload of the matching reply, or rejects on timeout. */
  promise: Promise<P>;
  /** Stop waiting (e.g. the component unmounted): the promise never settles. */
  cancel(): void;
}

export class HostRequestTimeout extends Error {
  constructor(responseType: string) {
    super(`${responseType} request timed out`);
    this.name = 'HostRequestTimeout';
  }
}

/**
 * Listen to every message the extension host posts. Returns the function that
 * stops listening, to return from `onMount`/`$effect` or call on teardown.
 */
export function onHostMessage(handler: (msg: ExtensionMessage) => void): () => void {
  const listener = (event: MessageEvent<ExtensionMessage>) => {
    if (event.data) handler(event.data);
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}

let counter = 0;

/**
 * Send a request to the extension host and wait for its reply: the first
 * `responseType` message whose `payload.requestId` matches this request's id.
 * Each call gets its own id, so concurrent requests (or a reply meant for a
 * modal that was closed and reopened) never cross.
 */
export function requestFromHost<T extends ResponseType>(
  responseType: T,
  build: (requestId: string) => WebviewMessage,
  timeoutMs: number,
): HostRequest<ResponsePayload<T>> {
  const requestId = `${responseType}-${++counter}`;
  let cleanup = () => {};
  const promise = new Promise<ResponsePayload<T>>((resolve, reject) => {
    const handler = (event: MessageEvent<ExtensionMessage>) => {
      const msg = event.data;
      if (msg?.type !== responseType) return;
      const payload = (msg as { payload?: { requestId?: string } }).payload;
      if (payload?.requestId !== requestId) return;
      cleanup();
      resolve(payload as ResponsePayload<T>);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new HostRequestTimeout(responseType));
    }, timeoutMs);
    cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener('message', handler);
    };
    window.addEventListener('message', handler);
  });
  getVsCodeApi().postMessage(build(requestId));
  return { promise, cancel: () => cleanup() };
}
