import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { signatureStore } from '../signatures.svelte';

function requests(): string[][] {
  return globalThis.__postedMessages
    .map((m) => m.data as { type: string; payload: { hashes: string[] } })
    .filter((m) => m.type === 'getSignatureStatuses')
    .map((m) => m.payload.hashes);
}

describe('signatureStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    signatureStore.clear();
    globalThis.__postedMessages = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('batches reads within 100ms into one request', () => {
    signatureStore.status('a');
    signatureStore.status('b');
    signatureStore.status('a');
    expect(requests()).toEqual([]);
    vi.advanceTimersByTime(100);
    expect(requests()).toEqual([['a', 'b']]);
  });

  it('does not re-request a hash already requested or cached', () => {
    signatureStore.status('a');
    vi.advanceTimersByTime(100);
    signatureStore.status('a');
    vi.advanceTimersByTime(100);
    expect(requests()).toHaveLength(1);
    signatureStore.receive({ a: 'good' });
    expect(signatureStore.status('a')).toBe('good');
    vi.advanceTimersByTime(100);
    expect(requests()).toHaveLength(1);
  });

  it('retryFailed re-queues only hashes whose request was answered without them', () => {
    signatureStore.status('a');
    signatureStore.status('b');
    vi.advanceTimersByTime(100);
    signatureStore.receive({ a: 'good' }, ['a', 'b']);
    signatureStore.retryFailed();
    signatureStore.status('a');
    signatureStore.status('b');
    vi.advanceTimersByTime(100);
    expect(requests().at(-1)).toEqual(['b']);
  });

  it('retryFailed leaves a request still in flight alone', () => {
    signatureStore.status('a');
    vi.advanceTimersByTime(100);
    signatureStore.status('b');
    vi.advanceTimersByTime(100);
    // Only the first request was answered; 'b' is still being verified.
    signatureStore.receive({ a: 'good' }, ['a']);
    signatureStore.retryFailed();
    signatureStore.status('b');
    vi.advanceTimersByTime(100);
    expect(requests()).toEqual([['a'], ['b']]);
  });

  it('clear drops cache and pending queue', () => {
    signatureStore.status('a');
    signatureStore.clear();
    vi.advanceTimersByTime(100);
    expect(requests()).toEqual([]);
    signatureStore.receive({ b: 'good' });
    signatureStore.clear();
    expect(signatureStore.status('b')).toBeUndefined();
  });

  it('posts a plain array, which the host can clone', () => {
    // The setup's postMessage stub clones what it is given, as the host does,
    // so a reactive proxy would have thrown before it was recorded.
    signatureStore.status('a');
    vi.advanceTimersByTime(100);
    expect(requests()).toEqual([['a']]);
  });
});
