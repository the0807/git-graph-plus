import { describe, it, expect } from 'vitest';
import { avatarStore } from '../avatars.svelte';

const TRANSPARENT_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

// Read the messages the store posted to the extension host via the recording
// stub installed in the webview test setup.
function postedTypes(): string[] {
  return globalThis.__postedMessages.map((m) => (m.data as { type: string }).type);
}

describe('avatarStore', () => {
  it('returns a transparent pixel and requests the avatar on first read', () => {
    const result = avatarStore.url('first@example.com');

    expect(result).toBe(TRANSPARENT_PIXEL);
    expect(postedTypes()).toContain('getAvatar');
    const msg = globalThis.__postedMessages.at(-1)?.data as {
      type: string;
      payload: { email: string };
    };
    expect(msg.payload).toEqual({ email: 'first@example.com' });
  });

  it('does not re-request a key that is already pending', () => {
    avatarStore.url('second@example.com');
    const countAfterFirst = globalThis.__postedMessages.length;
    avatarStore.url('second@example.com'); // same key — should not re-post
    expect(globalThis.__postedMessages.length).toBe(countAfterFirst);
  });

  it('serves a resolved data URI after receive()', () => {
    const dataUri = 'data:image/png;base64,AAAA';
    avatarStore.receive('third@example.com', dataUri);
    expect(avatarStore.url('third@example.com')).toBe(dataUri);
  });

  it('treats a null receive() as resolved-but-unavailable (transparent pixel, no re-request)', () => {
    avatarStore.receive('fourth@example.com', null);
    const countBefore = globalThis.__postedMessages.length;
    const result = avatarStore.url('fourth@example.com');
    expect(result).toBe(TRANSPARENT_PIXEL);
    // It is cached as '' so url() must not fire another getAvatar request.
    expect(globalThis.__postedMessages.length).toBe(countBefore);
  });

  it('normalizes email casing and whitespace into the same cache key', () => {
    avatarStore.receive('Fifth@Example.com', 'data:image/png;base64,BBBB');
    expect(avatarStore.url('  fifth@example.com  ')).toBe('data:image/png;base64,BBBB');
  });

  it('shares one cache entry for every display slot of a person', () => {
    avatarStore.url('sixth@example.com');
    const countAfterFirst = globalThis.__postedMessages.length;
    avatarStore.url('Sixth@Example.com ');
    expect(globalThis.__postedMessages.length).toBe(countAfterFirst);
  });
});
