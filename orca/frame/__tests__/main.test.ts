// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';

const connection = vi.hoisted(() => ({
  open: vi.fn(async () => {}), send: vi.fn(), themeChanged: vi.fn(), shown: vi.fn(), hidden: vi.fn(),
}));
const followEditorFont = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../connection', () => ({ Connection: vi.fn(function () { return connection; }) }));
vi.mock('../page', () => ({ applyTheme: vi.fn(), stylePage: vi.fn(), isVisible: () => true, theme: () => 'dark' }));
vi.mock('../editor-font', () => ({ followEditorFont }));
vi.mock('../../worker/protocol', () => ({ parseViewFile: (text: string) => ({ text }) }));

const appScript = () => document.querySelector('script[src="../web/main.js"]');
let readFile: ReturnType<typeof vi.fn>;

async function boot(viewState = {}) {
  vi.stubGlobal('orca', { locale: 'en', plugin: {}, document: { get: readFile, ...viewState }, on: vi.fn() });
  vi.resetModules();
  await import('../main');
}

describe('the graph tab', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    vi.clearAllMocks();
    readFile = vi.fn(async () => ({ content: { text: 'view' } }));
  });

  it('connects to the repository of its view file before it loads the app', async () => {
    connection.open.mockImplementationOnce(async () => { expect(appScript()).toBeNull(); });
    await boot();
    await vi.waitFor(() => expect(appScript()).not.toBeNull());
    expect(connection.open).toHaveBeenCalledWith({ text: 'view' }, 'en');
    expect(followEditorFont).toHaveBeenCalledOnce();
    window.acquireVsCodeApi().postMessage({ type: 'webviewReady' });
    expect(connection.send).toHaveBeenCalledWith({ type: 'webviewReady' });
  });

  it('keeps the state of the app with Orca, where it can', async () => {
    const setViewState = vi.fn();
    await boot({ getViewState: () => ({ view: 1 }), setViewState });
    await vi.waitFor(() => expect(appScript()).not.toBeNull());
    const api = window.acquireVsCodeApi();
    expect(api.getState()).toEqual({ view: 1 });
    api.setState({ view: 2, none: undefined });
    expect(setViewState.mock.calls).toEqual([[{ view: 2 }]]);
    expect(Object.keys(setViewState.mock.calls[0][0])).toEqual(['view']);
    setViewState.mockImplementation(() => { throw new Error('too long'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    api.setState({ view: 3 });
    expect([api.getState(), warn.mock.calls.length]).toEqual([{ view: 3 }, 1]);
    warn.mockRestore();
  });

  it('keeps it in the page in an older Orca', async () => {
    await boot();
    await vi.waitFor(() => expect(appScript()).not.toBeNull());
    const api = window.acquireVsCodeApi();
    expect(api.getState()).toBeUndefined();
    api.setState({ view: 1 });
    expect(api.getState()).toEqual({ view: 1 });
  });

  it('says why it could not connect, and tries again from there', async () => {
    connection.open.mockRejectedValueOnce(new Error('no worker'));
    await boot();
    await vi.waitFor(() => expect(document.body.textContent).toContain('no worker'));
    expect(appScript()).toBeNull();
    document.querySelector('button')!.click();
    await vi.waitFor(() => expect(appScript()).not.toBeNull());
  });
});
