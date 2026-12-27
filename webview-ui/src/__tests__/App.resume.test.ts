import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.svelte';
import { makeCommit, makeGraphData } from '../components/graph/__tests__/CommitGraph.helpers';
import { ROW_HEIGHT } from '../lib/graph-viewport';
import { uiStore } from '../lib/stores/ui.svelte';
import { getVsCodeApi } from '../lib/vscode-api';
import { postFromHost } from './host-reply';

afterEach(() => { vi.restoreAllMocks(); });

it('goes back to the commit and the place of before it was loaded again', async () => {
  let state: unknown = { view: { mode: 'graph', selected: 'h30', anchor: { hash: 'h25', offset: 4 }, limit: 300, panelRatio: 0.4 } };
  vi.spyOn(getVsCodeApi(), 'getState').mockImplementation(() => state);
  vi.spyOn(getVsCodeApi(), 'setState').mockImplementation(next => { state = next; });
  // happy-dom has no layout.
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  const { container } = render(App);
  await tick();
  const asked = globalThis.__postedMessages.map(m => m.data as { type: string; payload?: unknown }).find(m => m.type === 'getLog');
  expect(asked?.payload).toEqual({ limit: 300 });

  postFromHost('logData', { ...makeGraphData(Array.from({ length: 60 }, (_, i) => makeCommit(`h${i}`, `c${i}`))), currentLimit: 300 });
  await tick();
  expect(uiStore.selectedCommitHash).toBe('h30');
  expect(container.querySelector('.commit-graph')!.scrollTop).toBe(25 * ROW_HEIGHT + 4);
});
