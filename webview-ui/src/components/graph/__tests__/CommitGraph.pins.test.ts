import { describe, expect, it } from 'vitest';
import { tick } from 'svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { makeCommit, makeGraphData, renderCommitGraph } from './CommitGraph.helpers';

describe('the pin on a pinned branch\'s node', () => {
  it('is drawn above the nodes the extension marked, on any kind of node', async () => {
    const data = makeGraphData([makeCommit('h3', 'three', ['h2']), makeCommit('h2', 'two', ['h1']), makeCommit('h1', 'one')]);
    data.dots!.marks = { 0: { type: 'head', pinned: true }, 1: { fold: 'expanded', pinned: true } };
    commitStore.setData(data);
    const { container } = renderCommitGraph();
    await tick();
    const nodeY = [...container.querySelectorAll('.graph-lines .graph-node')].map(n => Number(n.getAttribute('cy')));
    const pinY = [...container.querySelectorAll('.graph-lines .pin')].map(n => Number(n.getAttribute('y')));
    expect(pinY).toHaveLength(2);
    pinY.forEach((y, i) => expect(y).toBeLessThan(nodeY[i]));
  });
});
