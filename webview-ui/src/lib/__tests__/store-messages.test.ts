import { describe, it, expect } from 'vitest';
import { applyStoreMessage } from '../store-messages';
import { uiStore } from '../stores/ui.svelte';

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

  it('leaves messages that touch view state to App', () => {
    expect(applyStoreMessage({ type: 'notGitRepo' })).toBe(false);
    expect(applyStoreMessage({ type: 'bisectState', payload: { message: 'x' } } as never)).toBe(false);
  });
});
