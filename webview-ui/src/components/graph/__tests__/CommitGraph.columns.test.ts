import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { uiPrefs } from '../../../lib/stores/uiPrefs.svelte';
import { makeCommit, makeGraphData, renderCommitGraph } from './CommitGraph.helpers';

describe('the widths of the graph columns', () => {
  beforeEach(() => commitStore.setData(makeGraphData([makeCommit('h1', 'one')])));
  afterEach(() => uiPrefs.reset());

  it('has a handle for each column right of the messages', async () => {
    const { getAllByRole } = renderCommitGraph();
    await tick();
    expect(getAllByRole('separator').map(h => h.getAttribute('aria-label')))
      .toEqual(['Resize the Author column', 'Resize the SHA column', 'Resize the Date column']);
  });

  it('changes a column with the keys and gives it its own width back on a double click', async () => {
    const { container, getAllByRole } = renderCommitGraph();
    await tick();
    const width = () => container.querySelector<HTMLElement>('.commit-graph')!.style.getPropertyValue('--author-col-width');
    const before = width();
    const handle = getAllByRole('separator')[0];
    await fireEvent.keyDown(handle, { key: 'Home' });
    expect(uiPrefs.graphColumns).toEqual({ author: 50, hash: null, date: null });
    expect(width()).toBe('50px');
    await fireEvent.dblClick(handle);
    expect(uiPrefs.graphColumns.author).toBeNull();
    expect(width()).toBe(before);
  });
});
