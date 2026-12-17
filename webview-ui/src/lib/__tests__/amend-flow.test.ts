import { describe, it, expect, beforeEach } from 'vitest';
import { openAmendFor } from '../amend-flow';
import { modalStore } from '../stores/modals.svelte';
import { branchStore } from '../stores/branches.svelte';
import type { Commit } from '../types';

const head = { hash: 'h1', abbreviatedHash: 'h1', subject: 'fix: x', body: 'why' } as Commit;
const MAIN = { name: 'main', current: true, ahead: 0, behind: 0, hash: 'h1' };

beforeEach(() => {
  modalStore.closeAll();
  branchStore.branches = [];
  globalThis.__postedMessages = [];
});

describe('openAmendFor', () => {
  it('opens Amend with the whole message and brings Source Control forward', () => {
    openAmendFor(head);
    expect(modalStore.amend).toEqual({ show: true, hash: 'h1', subject: 'fix: x', message: 'fix: x\n\nwhy', isPushed: false });
    expect(globalThis.__postedMessages.map(m => (m.data as { type: string }).type)).toContain('openScmView');
  });

  it('counts HEAD as pushed only when it matches an upstream that still exists', () => {
    branchStore.branches = [{ ...MAIN, upstream: 'origin/main' }];
    openAmendFor(head);
    expect(modalStore.amend.isPushed).toBe(true);
    branchStore.branches = [{ ...MAIN, upstream: 'origin/main', ahead: 1 }];
    openAmendFor(head);
    expect(modalStore.amend.isPushed).toBe(false);
    branchStore.branches = [{ ...MAIN, upstream: 'origin/main', upstreamGone: true }];
    openAmendFor(head);
    expect(modalStore.amend.isPushed).toBe(false);
  });
});
