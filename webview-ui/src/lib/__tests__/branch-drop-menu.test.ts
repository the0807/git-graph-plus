import { describe, expect, it } from 'vitest';
import { branchDropMenu } from '../commit-context-menu';
import { defaultsStore } from '../stores/defaults.svelte';

describe('branchDropMenu', () => {
  const drop = () => branchDropMenu('feat', 'main', new Set(['feat', 'main']))!.flatMap(item => (item.separator ? [] : [item]));

  it('merges with --no-ff unless the settings say otherwise', () => {
    defaultsStore.set({});
    expect(drop().map(item => item.flag)).toEqual([undefined, '--no-ff', undefined]);
  });

  it.each([
    ['no-ff', '--no-ff'], ['squash', '--squash'], ['default', undefined],
  ])('merges as gitGraphPlus.defaults.dragMerge.mode says (%s), and shows that', (mode, flag) => {
    // The Merge modal's own type is not the drag's.
    defaultsStore.set({ dragMerge: { mode }, merge: { mode: 'squash' } });
    const merge = drop()[1];
    expect(merge.flag).toBe(flag);
    globalThis.__postedMessages = [];
    merge.action();
    expect(globalThis.__postedMessages.map(m => m.data)).toEqual([{ type: 'dragMerge', payload: { source: 'feat', target: 'main', mode } }]);
  });
});
