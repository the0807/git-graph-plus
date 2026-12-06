import { describe, it, expect, afterEach } from 'vitest';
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

describe('avatarStore — disabled (avatars off)', () => {
  afterEach(() => {
    avatarStore.setMode('online');
  });

  it('returns the transparent pixel and posts no getAvatar while disabled', () => {
    avatarStore.setMode('off');
    globalThis.__postedMessages = [];
    expect(avatarStore.url('hidden@example.com')).toBe(TRANSPARENT_PIXEL);
    expect(globalThis.__postedMessages.length).toBe(0);
  });

  it('resumes requesting and serving avatars after re-enabling', () => {
    avatarStore.setMode('off');
    globalThis.__postedMessages = [];
    expect(avatarStore.url('resume@example.com')).toBe(TRANSPARENT_PIXEL);
    expect(postedTypes()).not.toContain('getAvatar');

    avatarStore.setMode('online');
    expect(avatarStore.url('resume@example.com')).toBe(TRANSPARENT_PIXEL);
    expect(postedTypes()).toContain('getAvatar');

    avatarStore.receive('resume@example.com', 'data:image/png;base64,RESUMED');
    expect(avatarStore.url('resume@example.com')).toBe('data:image/png;base64,RESUMED');
  });
});

describe('avatarStore — switching modes', () => {
  afterEach(() => {
    avatarStore.setMode('online');
  });

  it('drops avatars resolved under the old mode and requests them again', () => {
    avatarStore.receive('switch@example.com', 'data:image/png;base64,ONLINE');
    expect(avatarStore.url('switch@example.com')).toBe('data:image/png;base64,ONLINE');

    avatarStore.setMode('local');
    globalThis.__postedMessages = [];
    expect(avatarStore.url('switch@example.com')).toBe(TRANSPARENT_PIXEL);
    expect(postedTypes()).toEqual(['getAvatar']);
  });

  it('ignores a reply resolved in a different mode', () => {
    avatarStore.setMode('local');
    avatarStore.url('stale@example.com');

    avatarStore.receive('stale@example.com', 'data:image/png;base64,LATE', 'online');
    expect(avatarStore.url('stale@example.com')).toBe(TRANSPARENT_PIXEL);

    avatarStore.receive('stale@example.com', 'data:image/svg+xml;base64,LOCAL', 'local');
    expect(avatarStore.url('stale@example.com')).toBe('data:image/svg+xml;base64,LOCAL');
  });

  it('does not clear the cache when the mode is unchanged', () => {
    avatarStore.receive('same@example.com', 'data:image/png;base64,SAME');
    avatarStore.setMode('online');
    expect(avatarStore.url('same@example.com')).toBe('data:image/png;base64,SAME');
  });
});
