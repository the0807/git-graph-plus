import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import { CONFLICT_PREDICTION_TIMEOUT_MS } from '../../../lib/utils/conflict-prediction';
import CherryPickModal from '../CherryPickModal.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';
import { DEFAULT_MODAL_DEFAULTS } from '../../../lib/defaults-shape';

const ONE = [{ hash: 'abc1234def', abbreviatedHash: 'abc1234', subject: 'Fix login redirect' }];
const TWO = [
  { hash: 'aaaaaaa1', abbreviatedHash: 'aaaaaaa', subject: 'Add search' },
  { hash: 'bbbbbbb2', abbreviatedHash: 'bbbbbbb', subject: 'Test search' },
];

beforeEach(() => { i18n.setLocale('en'); });
afterEach(() => { defaultsStore.current = structuredClone(DEFAULT_MODAL_DEFAULTS); });

describe('CherryPickModal', () => {
  it('on mount, asks for a sequential cherry-pick conflict prediction', () => {
    render(CherryPickModal, {
      commits: ONE,
      branch: 'main',
      onClose: vi.fn(),
      onCherryPick: vi.fn(),
    });
    const posted = globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: Record<string, unknown> }>;
    const predict = posted.find(p => p.type === 'predictCherryPickConflicts');
    expect(predict).toBeDefined();
    expect(predict!.payload!.commits).toEqual(['abc1234def']);
    expect(typeof predict!.payload!.requestId).toBe('string');
  });

  it('shows the checking-conflicts spinner before a response arrives', () => {
    const { container } = render(CherryPickModal, {
      commits: ONE, branch: 'main',
      onClose: vi.fn(), onCherryPick: vi.fn(),
    });
    expect(container.querySelector('.spinner')).not.toBeNull();
  });

  it('updates the banner when a matching conflictPrediction response arrives', async () => {
    const { container } = render(CherryPickModal, {
      commits: ONE, branch: 'main',
      onClose: vi.fn(), onCherryPick: vi.fn(),
    });
    const posted = globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: Record<string, unknown> }>;
    const requestId = posted.find(p => p.type === 'predictCherryPickConflicts')!.payload!.requestId;

    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'conflictPrediction', payload: { hasConflict: true, files: ['a.ts', 'b.ts'], requestId } },
    }));
    await tick();

    expect(container.querySelector('.spinner')).toBeNull();
    expect(container.querySelector('.conflict-status.is-warning')).not.toBeNull();
  });

  it('ignores responses with a non-matching requestId (stale from prior mount)', async () => {
    const { container } = render(CherryPickModal, {
      commits: ONE, branch: 'main',
      onClose: vi.fn(), onCherryPick: vi.fn(),
    });

    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'conflictPrediction', payload: { hasConflict: true, files: ['x'], requestId: 'stale-id' } },
    }));
    await tick();
    // Spinner should still be visible because the response was rejected.
    expect(container.querySelector('.spinner')).not.toBeNull();
  });

  it('keeps checking past 5s, then says it could not check (never "no conflict")', async () => {
    vi.useFakeTimers();
    try {
      const { container } = render(CherryPickModal, {
        commits: ONE, branch: 'main',
        onClose: vi.fn(), onCherryPick: vi.fn(),
      });
      vi.advanceTimersByTime(5000);
      await tick();
      expect(container.querySelector('.spinner')).not.toBeNull();
      vi.advanceTimersByTime(CONFLICT_PREDICTION_TIMEOUT_MS);
      await tick();
      expect(container.querySelector('.spinner')).toBeNull();
      expect(container.querySelector('.conflict-status.is-success')).toBeNull();
      expect(container.querySelector('.conflict-status .codicon-question')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows "could not check" when the host answers unknown', async () => {
    const { container } = render(CherryPickModal, {
      commits: ONE, branch: 'main',
      onClose: vi.fn(), onCherryPick: vi.fn(),
    });
    const posted = globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: { requestId?: string } }>;
    const requestId = posted.find(p => p.type === 'predictCherryPickConflicts')!.payload!.requestId;
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'conflictPrediction', payload: { hasConflict: false, files: [], unknown: true, requestId } },
    }));
    await tick();
    await tick();
    expect(container.querySelector('.conflict-status.is-success')).toBeNull();
    expect(container.textContent).toContain("Couldn't check for conflicts");
  });

  it('forwards the noCommit checkbox state to onCherryPick (hiding pushAfter)', async () => {
    const onCherryPick = vi.fn();
    const { container } = render(CherryPickModal, {
      commits: ONE, branch: 'main',
      onClose: vi.fn(), onCherryPick,
    });
    const checkbox = container.querySelector<HTMLInputElement>('.modal-checkbox input[type="checkbox"]')!;
    await fireEvent.click(checkbox); // noCommit = true
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onCherryPick).toHaveBeenCalledWith({ noCommit: true, pushAfter: false });
  });

  it('forwards pushAfter when noCommit is unchecked', async () => {
    const onCherryPick = vi.fn();
    const { container } = render(CherryPickModal, {
      commits: ONE, branch: 'main',
      onClose: vi.fn(), onCherryPick,
    });
    // noCommit is off by default, so the pushAfter checkbox is shown second.
    const boxes = container.querySelectorAll<HTMLInputElement>('.modal-checkbox input[type="checkbox"]');
    expect(boxes).toHaveLength(2);
    await fireEvent.click(boxes[1]!); // pushAfter
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onCherryPick).toHaveBeenCalledWith({ noCommit: false, pushAfter: true });
  });

  it('hides the pushAfter checkbox when noCommit is checked', async () => {
    const { container } = render(CherryPickModal, {
      commits: ONE, branch: 'main',
      onClose: vi.fn(), onCherryPick: vi.fn(),
    });
    const noCommit = container.querySelector<HTMLInputElement>('.modal-checkbox input[type="checkbox"]')!;
    await fireEvent.click(noCommit);
    await tick();
    expect(container.querySelectorAll('.modal-checkbox input[type="checkbox"]')).toHaveLength(1);
  });

  it('initializes pushAfter checkbox from defaultsStore', () => {
    defaultsStore.current.cherryPick = { noCommit: false, pushAfter: true };
    const { container } = render(CherryPickModal, {
      commits: ONE, branch: 'main',
      onClose: vi.fn(), onCherryPick: vi.fn(),
    });
    const boxes = container.querySelectorAll<HTMLInputElement>('.modal-checkbox input[type="checkbox"]');
    expect(boxes[1]!.checked).toBe(true);
  });

  it('single commit: card shows "1 commit" → branch, and the list shows its SHA and subject', () => {
    const { container } = render(CherryPickModal, { commits: ONE, branch: 'main', onClose: vi.fn(), onCherryPick: vi.fn() });
    const card = container.querySelector('.modal-context-card')!;
    expect(card.textContent).toContain('1 commit');
    expect(card.textContent).not.toContain('abc1234');
    expect(card.textContent).toContain('main');
    expect(container.querySelector('.commit-list-hash')!.textContent).toBe('abc1234');
    expect(container.querySelector('.modal-desc')!.textContent).toBe('Apply the selected commit onto the current branch.');
    expect(container.querySelector('.commit-list-subject')!.textContent).toBe('Fix login redirect');
  });

  it('multiple commits: card shows the count, list shows each commit newest first, and all are predicted in order', () => {
    const { container } = render(CherryPickModal, { commits: TWO, branch: 'main', onClose: vi.fn(), onCherryPick: vi.fn() });
    expect(container.querySelector('.modal-context-card')!.textContent).toContain('2 commits');
    expect(container.querySelector('.modal-desc')!.textContent).toBe('Apply the selected commits onto the current branch.');
    const subjects = Array.from(container.querySelectorAll('.commit-list-subject')).map(el => el.textContent);
    expect(subjects).toEqual(['Test search', 'Add search']);
    const posted = globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: Record<string, unknown> }>;
    expect(posted.filter(p => p.type === 'predictCherryPickConflicts').at(-1)!.payload!.commits).toEqual(['aaaaaaa1', 'bbbbbbb2']);
  });

  it('multiple commits: forwards the checkbox options', async () => {
    const onCherryPick = vi.fn();
    const { container } = render(CherryPickModal, { commits: TWO, branch: 'main', onClose: vi.fn(), onCherryPick });
    await fireEvent.click(container.querySelectorAll<HTMLInputElement>('.modal-checkbox input[type="checkbox"]')[1]!);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onCherryPick).toHaveBeenCalledWith({ noCommit: false, pushAfter: true });
  });
});
