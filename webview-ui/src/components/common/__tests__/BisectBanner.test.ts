import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import BisectBanner from '../BisectBanner.svelte';
import type { BisectState } from '../../../lib/types';

const testing: BisectState = { phase: 'testing', current: 'abcdef1234567890', subject: 'Some commit subject', remaining: 3, steps: 2 };
const found: BisectState = { phase: 'found', culprit: 'abc1234567890abcdef1234567890abcdef1234567', subject: 'Broke the parser by inverting the condition' };

function types(): string[] {
  return globalThis.__postedMessages.map(m => (m.data as { type: string }).type);
}

describe('BisectBanner while testing', () => {
  it('shows the commit under test (short form) and the steps left', () => {
    const { container } = render(BisectBanner, { state: testing, onReset: vi.fn() });
    expect(container.querySelector('.bisect-hash')?.textContent).toBe('abcdef1');
    expect(container.querySelector('.bisect-remaining')).not.toBeNull();
    expect(container.querySelector('.bisect-banner.finished')).toBeNull();
  });

  it('shows Good/Bad/Skip/Reset action buttons', () => {
    const { container } = render(BisectBanner, { state: testing, onReset: vi.fn() });
    expect(container.querySelectorAll('button').length).toBe(4);
  });

  it('posts bisectGood, bisectBad and bisectSkip from their buttons', async () => {
    globalThis.__postedMessages = [];
    const { container } = render(BisectBanner, { state: testing, onReset: vi.fn() });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.success')!);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger')!);
    const skip = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(b => /skip/i.test(b.textContent ?? ''))!;
    await fireEvent.click(skip);
    expect(types()).toEqual(['bisectGood', 'bisectBad', 'bisectSkip']);
  });
});

describe('BisectBanner while waiting for good and bad', () => {
  it('shows neither a commit nor the steps left, but still the actions', () => {
    const { container } = render(BisectBanner, { state: { phase: 'waiting' }, onReset: vi.fn() });
    expect(container.querySelector('.bisect-hash')).toBeNull();
    expect(container.querySelector('.bisect-remaining')).toBeNull();
    expect(container.querySelectorAll('button').length).toBe(4);
  });
});

describe('BisectBanner once the culprit is found', () => {
  it('shows the culprit (short form) and its subject', () => {
    const { container } = render(BisectBanner, { state: found, onReset: vi.fn() });
    expect(container.querySelector('.bisect-banner.finished')).not.toBeNull();
    expect(container.querySelector('.bisect-culprit .bisect-hash')?.textContent).toBe('abc1234');
    expect(container.querySelector('.bisect-summary')?.textContent).toBe('Broke the parser by inverting the condition');
  });

  it('keeps only Reset, which calls onReset without posting', async () => {
    globalThis.__postedMessages = [];
    const onReset = vi.fn();
    const { container } = render(BisectBanner, { state: found, onReset });
    const buttons = container.querySelectorAll<HTMLButtonElement>('button');
    expect(buttons.length).toBe(1);
    expect(buttons[0].className).toContain('bisect-reset');
    await fireEvent.click(buttons[0]);
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(globalThis.__postedMessages).toEqual([]);
  });
});
