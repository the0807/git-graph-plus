import { describe, it, expect } from 'vitest';
import { getVsCodeApi } from '../vscode-api';
import { stateProxy } from '../../__tests__/state-proxy.svelte';

// The host structured-clones every message and state, and a $state proxy
// throws DataCloneError there (the test stub in setup.ts clones the same way).
describe('getVsCodeApi', () => {
  it('posts a $state proxy as a plain copy instead of throwing', () => {
    const remoteFilter = stateProxy(['origin', 'fork']);
    getVsCodeApi().postMessage({ type: 'getLog', payload: { remoteFilter } });
    expect(globalThis.__postedMessages.at(-1)?.data).toEqual({ type: 'getLog', payload: { remoteFilter: ['origin', 'fork'] } });
  });

  it('saves a $state proxy as webview state without throwing', () => {
    expect(() => getVsCodeApi().setState(stateProxy({ scroll: 3 }))).not.toThrow();
  });
});
