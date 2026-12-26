import { describe, expect, it } from 'vitest';
import { tick } from 'svelte';
import { commitStore } from '../../../lib/stores/commits.svelte';
import { makeCommit, makeGraphData, renderCommitGraph } from './CommitGraph.helpers';

describe('the pin on a pinned branch\'s node', () => {
  it('is drawn above the nodes the extension marked, on any kind of node', async () => {
    const data = makeGraphData([makeCommit('h3', 'three', ['h2']), makeCommit('h2', 'two', ['h1']), makeCommit('h1', 'one')]);
    const dots = data.dots!.map((dot, i) => (i === 0 ? { ...dot, type: 'head' as const, pinned: true } : i === 1 ? { ...dot, fold: 'expanded' as const, pinned: true } : dot));
    commitStore.setData({ ...data, dots });
    const { container } = renderCommitGraph();
    await tick();
    const nodeY = [...container.querySelectorAll('.graph-lines circle')].map(n => Number(n.getAttribute('cy')));
    const pinY = [...container.querySelectorAll('.graph-lines .pin')].map(n => Number(n.getAttribute('y')));
    expect(pinY).toHaveLength(2);
    pinY.forEach((y, i) => expect(y).toBeLessThan(nodeY[i]));
  });
});
