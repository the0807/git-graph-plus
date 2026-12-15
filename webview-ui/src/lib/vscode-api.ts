import type { WebviewMessage } from '../../../src/utils/message-bus';

export type { WebviewMessage };
export type { ExtensionMessage } from '../../../src/utils/message-bus';

interface VsCodeApi {
  /** Typed against the host's protocol: a message MainPanel can't route fails to compile. */
  postMessage(message: WebviewMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

let api: VsCodeApi | undefined;

export function getVsCodeApi(): VsCodeApi {
  if (!api) {
    api = acquireVsCodeApi();
  }
  return api;
}
