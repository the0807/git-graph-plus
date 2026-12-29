import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExtensionMessage } from '../../vscode-api';
import type { Ref } from '../../types';
import { checkoutProgress } from '../checkout-progress.svelte';

const topic: Ref = { type: 'branch', name: 'topic' };
const error = (source?: 'checkout' | 'getCommitDiff') => ({ type: 'error', payload: { message: 'x', source } }) as ExtensionMessage;
const complete = { type: 'operationComplete', payload: { operation: 'checkout' } } as ExtensionMessage;
const refresh = { type: 'fullRefresh' } as ExtensionMessage;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { checkoutProgress.clear(); vi.useRealTimers(); });

describe('checkoutProgress', () => {
  it('shows only once the checkout takes a while, on the badge it is for', () => {
    checkoutProgress.start('topic');
    expect(checkoutProgress.isFor(topic)).toBe(false);
    vi.advanceTimersByTime(200);
    expect(checkoutProgress.isFor(topic)).toBe(true);
    expect(checkoutProgress.isFor({ type: 'branch', name: 'other' })).toBe(false);
    expect(checkoutProgress.isFor({ type: 'tag', name: 'topic' })).toBe(false);

    checkoutProgress.start('refs/tags/v1');
    vi.advanceTimersByTime(200);
    expect(checkoutProgress.isFor({ type: 'tag', name: 'v1' })).toBe(true);
  });

  it('never shows for a quick one', () => {
    checkoutProgress.start('topic');
    checkoutProgress.receive(complete);
    checkoutProgress.receive({ type: 'headMoved' } as ExtensionMessage);
    vi.advanceTimersByTime(1000);
    expect(checkoutProgress.isFor(topic)).toBe(false);
  });

  it('ends with the graph that shows it, or with its own failure', () => {
    const showsAfter = (...messages: ExtensionMessage[]) => {
      checkoutProgress.start('topic');
      vi.advanceTimersByTime(200);
      for (const msg of messages) checkoutProgress.receive(msg);
      return checkoutProgress.isFor(topic);
    };
    expect(showsAfter(refresh, error('getCommitDiff'))).toBe(true);
    expect(showsAfter(complete)).toBe(true);
    expect(showsAfter(complete, refresh)).toBe(false);
    expect(showsAfter(error('checkout'))).toBe(false);
    expect(showsAfter(error())).toBe(false);
    expect(showsAfter({ type: 'conflictData' } as ExtensionMessage)).toBe(false);
  });
});
