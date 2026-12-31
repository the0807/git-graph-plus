import type { WebviewMessage } from '../../../src/utils/message-bus';
import { toPlain } from './utils/plain.svelte';

export type { WebviewMessage };
export type { ExtensionMessage } from '../../../src/utils/message-bus';
/** A message of the host as it arrives. Only the app reads the logs, and unpacks them. */
export type { SentMessage } from '../../../src/utils/log-transfer';

interface VsCodeApi {
  /** Typed against the host's protocol: a message MainPanel can't route fails to compile. */
  postMessage(message: WebviewMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}

/** The host's own API: it structured-clones what it is given. */
interface RawVsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): RawVsCodeApi;

let api: VsCodeApi | undefined;

export function getVsCodeApi(): VsCodeApi {
  if (!api) {
    const raw = acquireVsCodeApi();
    // Unwrap $state proxies here, once, so no caller has to remember to.
    api = {
      postMessage: message => raw.postMessage(toPlain(message)),
      getState: () => raw.getState(),
      setState: state => raw.setState(toPlain(state)),
    };
  }
  return api;
}
