import { describe, it, expect, vi, type Mock } from 'vitest';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);

import { V } from './handlers.vscode-mock';
import { useHandlerHarness } from './handlers.helpers';

const { h, send, gitReturns } = useHandlerHarness();

describe('app handlers', () => {
  it('openExternalUrl opens an http(s) link as it is written', async () => {
    const url = 'https://example.com/a%2Fb?q=c%2B%2B%26d#e';
    await send({ type: 'openExternalUrl', payload: { url } });
    expect(V.openExternal.mock.calls).toEqual([[url]]);
  });

  // A commit message is someone else's text: a link in it must not open a
  // local file or run a command URI.
  it.each(['file:///etc/passwd', 'command:workbench.action.terminal.new', 'javascript:alert(1)', 'vscode://x'])(
    'openExternalUrl refuses %s',
    async (url) => {
      await send({ type: 'openExternalUrl', payload: { url } });
      expect(V.openExternal).not.toHaveBeenCalled();
    },
  );

  it('getUserDetails answers a failed read with null, so the webview stops waiting', async () => {
    (h.gitProxy as Record<string, Mock>).getUserDetails.mockRejectedValueOnce(new Error('boom'));
    await send({ type: 'getUserDetails', payload: { requestId: 'u1' } });
    expect(h.posted.find(m => m.type === 'userDetailsData')?.payload).toEqual({ requestId: 'u1', details: null });
  });

  it('setUserDetails writes the identity at the chosen scope and confirms it', async () => {
    const set = gitReturns('setUserIdentity', undefined);
    await send({ type: 'setUserDetails', payload: { scope: 'local', name: 'A', email: 'a@x' } });
    expect(set).toHaveBeenCalledWith('local', 'A', 'a@x');
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('setUserDetails');
    expect(V.showInformationMessage).toHaveBeenCalledWith('User details saved for this repository');
  });

  it('copyToClipboard copies the text and reports it', async () => {
    await send({ type: 'copyToClipboard', payload: { text: 'abc1234' } });
    expect(V.writeText).toHaveBeenCalledWith('abc1234');
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('copied');
  });
});
