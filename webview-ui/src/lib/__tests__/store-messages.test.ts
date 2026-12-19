import { describe, it, expect } from 'vitest';
import { applyStoreMessage } from '../store-messages';
import { uiStore } from '../stores/ui.svelte';
import { statsStore } from '../stores/stats.svelte';
import { commitStore } from '../stores/commits.svelte';

describe('applyStoreMessage', () => {
  it('writes a setting into its store and reports it as handled', () => {
    expect(applyStoreMessage({ type: 'setLoadMoreCount', payload: { count: 321 } })).toBe(true);
    expect(uiStore.loadMoreCount).toBe(321);
  });

  it('writes both double-click settings', () => {
    applyStoreMessage({ type: 'setDoubleClickCheckout', payload: { commitRow: true, refBadge: false } });
    expect(uiStore.dblClickCheckoutCommitRow).toBe(true);
    expect(uiStore.dblClickCheckoutRefBadge).toBe(false);
  });

  it('swaps in the uncommitted row', () => {
    const row = { hash: 'UNCOMMITTED', abbreviatedHash: 'UNCOMMITTED', subject: 'Uncommitted changes (3)', body: '', parents: [], refs: [], author: { name: '', email: '', date: '' }, committer: { name: '', email: '', date: '' } };
    commitStore.setData({ commits: [{ ...row, subject: 'Uncommitted changes (1)' }] });
    expect(applyStoreMessage({ type: 'uncommittedRow', payload: { row } })).toBe(true);
    expect(commitStore.commits[0].subject).toBe('Uncommitted changes (3)');
  });

  it('drops the last statistics on a repo switch, not on a ref change', () => {
    const stats = { byAuthor: [], byWeekdayHour: [] };
    statsStore.set('all', stats);
    expect(applyStoreMessage({ type: 'repoChanged', payload: { what: 'refs' } })).toBe(false);
    expect(statsStore.current).toBe(stats);
    expect(applyStoreMessage({ type: 'repoChanged', payload: { what: 'repo' } })).toBe(false);
    expect(statsStore.current).toBeNull();
  });

  it('leaves messages that touch view state to App', () => {
    expect(applyStoreMessage({ type: 'notGitRepo' })).toBe(false);
    expect(applyStoreMessage({ type: 'bisectState', payload: { state: null } })).toBe(false);
  });
});
