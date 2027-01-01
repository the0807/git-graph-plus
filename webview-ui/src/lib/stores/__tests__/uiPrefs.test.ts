import { describe, it, expect, beforeEach, vi } from 'vitest';

// Hoist the postMessage spy so the vi.mock factory can reference it.
const { postMessageMock } = vi.hoisted(() => ({ postMessageMock: vi.fn() }));

// Mock the vscode-api module so getState/setState hit an in-memory store.
let state: Record<string, unknown> = {};
vi.mock('../../vscode-api', () => ({
  getVsCodeApi: () => ({
    postMessage: postMessageMock,
    getState: () => state,
    setState: (s: Record<string, unknown>) => { state = s; },
  }),
}));

describe('uiPrefs', () => {
  beforeEach(() => {
    state = {};
    postMessageMock.mockClear();
    vi.resetModules();
  });

  it('defaults to inline diff mode and tree view', async () => {
    const { createUiPrefs } = await import('../uiPrefs.svelte');
    const p = createUiPrefs();
    expect(p.diffMode).toBe('inline');
    expect(p.fileViewMode).toBe('tree');
    expect(p.fileSortKey).toBe('path');
  });

  it('set persists and posts setUiPref', async () => {
    const { createUiPrefs } = await import('../uiPrefs.svelte');
    const p = createUiPrefs();
    p.set({ fileSortKey: 'status' });
    expect(p.fileSortKey).toBe('status');
    expect(state).toMatchObject({ uiPrefs: { fileSortKey: 'status' } });
    expect(postMessageMock).toHaveBeenCalledWith({ type: 'setUiPref', payload: { fileSortKey: 'status' } });
  });

  it('hydrate applies fileSortKey', async () => {
    const { createUiPrefs } = await import('../uiPrefs.svelte');
    const p = createUiPrefs();
    p.hydrate({ diffMode: 'inline', fileViewMode: 'list', fileSortKey: 'name', pipelineListWidth: 300, pipelineLogRatio: 0.4, wrapLogLines: true, pipelineListFolded: true, hidePipelineRequests: true, followMessages: false, showFileLines: true, graphColumns: { author: 200, hash: null, date: 90 } });
    expect(p.fileSortKey).toBe('name');
  });

  it('persists diffMode to vscode state', async () => {
    const { createUiPrefs } = await import('../uiPrefs.svelte');
    const p = createUiPrefs();
    p.set({ diffMode: 'side-by-side' });
    expect(state).toMatchObject({ uiPrefs: { diffMode: 'side-by-side' } });
  });

  it('restores persisted values on init', async () => {
    state = { uiPrefs: { diffMode: 'side-by-side', fileViewMode: 'list' } };
    const { createUiPrefs } = await import('../uiPrefs.svelte');
    const p = createUiPrefs();
    expect(p.diffMode).toBe('side-by-side');
    expect(p.fileViewMode).toBe('list');
  });

  it('falls back to the default for a stored value that is not a known one', async () => {
    state = { uiPrefs: { diffMode: 'split', fileViewMode: 'list', fileSortKey: null } };
    const { createUiPrefs } = await import('../uiPrefs.svelte');
    const p = createUiPrefs();
    expect(p.diffMode).toBe('inline');
    expect(p.fileViewMode).toBe('list');
    expect(p.fileSortKey).toBe('path');
  });

  it('merges without clobbering other state keys', async () => {
    state = { someOther: 42 };
    const { createUiPrefs } = await import('../uiPrefs.svelte');
    const p = createUiPrefs();
    p.set({ fileViewMode: 'list' });
    expect(state).toMatchObject({ someOther: 42, uiPrefs: { fileViewMode: 'list' } });
  });

  it('set posts setUiPref to extension', async () => {
    const { createUiPrefs } = await import('../uiPrefs.svelte');
    const p = createUiPrefs();
    p.set({ diffMode: 'side-by-side' });
    expect(postMessageMock).toHaveBeenCalledWith({ type: 'setUiPref', payload: { diffMode: 'side-by-side' } });
  });

  it('hydrate updates state without posting to extension', async () => {
    const { createUiPrefs } = await import('../uiPrefs.svelte');
    const p = createUiPrefs();
    p.hydrate({ diffMode: 'side-by-side', fileViewMode: 'list', fileSortKey: 'path', pipelineListWidth: 300, pipelineLogRatio: 0.4, wrapLogLines: true, pipelineListFolded: true, hidePipelineRequests: true, followMessages: false, showFileLines: true, graphColumns: { author: 200, hash: null, date: 90 } });
    expect(p.diffMode).toBe('side-by-side');
    expect(p.fileViewMode).toBe('list');
    expect(postMessageMock).not.toHaveBeenCalled();
  });
});
