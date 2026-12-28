import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOVER_DELAY_MS } from '../../hover-delay';
import { pipelineHover } from '../pipeline-hover.svelte';

const icon = document.createElement('button');

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  for (const hash of ['a', 'b']) pipelineHover.hide(hash);
  vi.useRealTimers();
});

describe('pipelineHover', () => {
  it('shows a card once the pointer has rested on the icon, also when a focus comes in between', () => {
    pipelineHover.show('a', icon);
    vi.advanceTimersByTime(HOVER_DELAY_MS - 1);
    pipelineHover.show('a', icon);
    expect(pipelineHover.at).toBeNull();
    vi.advanceTimersByTime(1);
    expect(pipelineHover.at?.hash).toBe('a');
    pipelineHover.hide('a');
    expect(pipelineHover.at).toBeNull();
  });

  it('shows none for an icon the pointer only passed, and waits again on the next', () => {
    pipelineHover.show('a', icon);
    vi.advanceTimersByTime(HOVER_DELAY_MS - 1);
    pipelineHover.show('b', icon);
    pipelineHover.hide('a');
    vi.advanceTimersByTime(HOVER_DELAY_MS - 1);
    expect(pipelineHover.at).toBeNull();
    vi.advanceTimersByTime(1);
    expect(pipelineHover.at?.hash).toBe('b');
    pipelineHover.hide('b');
    pipelineHover.show('a', icon);
    pipelineHover.hide('a');
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    expect(pipelineHover.at).toBeNull();
  });
});
