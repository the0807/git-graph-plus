import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCommit, makeGraphData } from '../../components/graph/__tests__/CommitGraph.helpers';
import { applyLog } from '../apply-log';
import { commitStore } from '../stores/commits.svelte';
import { graphViewStore } from '../stores/graph-view';
import { uiStore } from '../stores/ui.svelte';
import { rememberView, resumeView } from '../view-memory';
import { getVsCodeApi } from '../vscode-api';

describe('the view a reloaded tab goes back to', () => {
  let state: unknown;
  const log = (...hashes: string[]) => ({ ...makeGraphData(hashes.map(hash => makeCommit(hash, hash))), currentLimit: 500 });
  const anchor = { hash: 'b', offset: 12 };
  /** The page is loaded anew: only the saved state is left. */
  function reload() {
    uiStore.reset();
    commitStore.reset();
    graphViewStore.reset();
    return resumeView();
  }

  beforeEach(() => {
    state = { uiPrefs: { diffMode: 'inline' } };
    vi.spyOn(getVsCodeApi(), 'getState').mockImplementation(() => state);
    vi.spyOn(getVsCodeApi(), 'setState').mockImplementation(next => { state = structuredClone(next); });
    resumeView();
    applyLog(log('a', 'b', 'c'));
  });
  afterEach(() => { vi.restoreAllMocks(); state = undefined; reload(); });

  it('is the same view, commit, place and panel height, once the graph is loaded', () => {
    uiStore.viewMode = 'stats';
    uiStore.selectCommit('c');
    uiStore.bottomPanelRatio = 0.3;
    graphViewStore.anchor = anchor;
    rememberView();
    expect(state).toMatchObject({ uiPrefs: { diffMode: 'inline' } });

    expect(reload()).toEqual({ limit: 500 });
    expect([uiStore.viewMode, uiStore.bottomPanelRatio, uiStore.selectedCommitHash]).toEqual(['stats', 0.3, null]);
    // Gone again before the log came: nothing is lost.
    uiStore.viewMode = 'graph';
    rememberView();
    reload();
    applyLog(log('a', 'b', 'c'));
    expect([uiStore.viewMode, uiStore.selectedCommitHash, graphViewStore.anchor]).toEqual(['graph', 'c', anchor]);
  });

  it('only goes back once, and not to a commit that is gone', () => {
    uiStore.selectCommit('c');
    rememberView();
    reload();
    applyLog(log('a', 'b'));
    expect(uiStore.selectedCommitHash).toBeNull();
    applyLog(log('a', 'b', 'c'));
    expect(uiStore.selectedCommitHash).toBeNull();
  });

  it('loads the usual number of commits for the start of the graph, and never too many', () => {
    rememberView();
    expect(reload()).toEqual({ limit: null });
    applyLog({ ...log('a'), currentLimit: 50_000 });
    uiStore.selectCommit('a');
    rememberView();
    expect(reload()).toEqual({ limit: 10_000 });
  });

  it('takes no value it does not know', () => {
    state = { view: { mode: 'other', selected: 1, anchor: { hash: 'a' }, limit: '9', panelRatio: 7 } };
    expect(reload()).toEqual({ limit: null });
    expect([uiStore.viewMode, uiStore.bottomPanelRatio]).toEqual(['graph', 0.7]);
    applyLog(log('a'));
    expect([uiStore.selectedCommitHash, graphViewStore.anchor]).toEqual([null, null]);
  });
});
