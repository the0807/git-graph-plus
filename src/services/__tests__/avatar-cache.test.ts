import { createHash } from 'crypto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AvatarCache, avatarUrl, AVATAR_SIZE, type AvatarFetcher } from '../avatar-cache';
import { localAvatar } from '../local-avatar';

// A fake fetcher that records every URL it is asked to fetch and returns a
// fixed PNG payload, so tests never touch the network.
function makeFetcher(): { fetcher: AvatarFetcher; calls: string[] } {
  const calls: string[] = [];
  const fetcher: AvatarFetcher = async (url) => {
    calls.push(url);
    return { data: Buffer.from([0x89, 0x50, 0x4e, 0x47]), contentType: 'image/png' };
  };
  return { fetcher, calls };
}

describe('AvatarCache', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ggp-avatar-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('fetches an avatar once and returns a base64 data URI', async () => {
    const { fetcher, calls } = makeFetcher();
    const cache = new AvatarCache(null, fetcher);

    const uri = await cache.get('Alice@Example.com');

    expect(uri).toMatch(/^data:image\/png;base64,/);
    expect(calls).toHaveLength(1);
    // Email is hashed lowercase+trimmed per the gravatar spec.
    expect(calls[0]).toContain('https://www.gravatar.com/avatar/');
    // One fixed (HiDPI) size for every avatar slot.
    expect(calls[0]).toContain(`s=${AVATAR_SIZE}`);
  });

  it('caches one image per person and persists it under the fixed size', async () => {
    const { fetcher, calls } = makeFetcher();
    const cache = new AvatarCache(tmpDir, fetcher);
    await cache.get('alice@example.com');
    await cache.get('Alice@Example.com');
    expect(calls).toHaveLength(1);
    const files = await fs.readdir(tmpDir);
    expect(files).toHaveLength(1);
    expect(files[0].endsWith(`-${AVATAR_SIZE}-v2`)).toBe(true);
  });

  it('serves repeat requests from memory without re-fetching', async () => {
    const { fetcher, calls } = makeFetcher();
    const cache = new AvatarCache(null, fetcher);

    await cache.get('alice@example.com');
    await cache.get('  Alice@Example.com  '); // same identity after normalization

    expect(calls).toHaveLength(1);
  });

  it('de-duplicates concurrent requests for the same avatar', async () => {
    const { fetcher, calls } = makeFetcher();
    const cache = new AvatarCache(null, fetcher);

    const [a, b] = await Promise.all([
      cache.get('alice@example.com'),
      cache.get('alice@example.com'),
    ]);

    expect(a).toBe(b);
    expect(calls).toHaveLength(1);
  });

  it('downloads at most six avatars at once (#38)', async () => {
    let active = 0, peak = 0;
    const fetcher: AvatarFetcher = async () => {
      peak = Math.max(peak, ++active);
      await new Promise(r => setTimeout(r, 1));
      active--;
      return { data: Buffer.from('x'), contentType: 'image/png' };
    };
    const cache = new AvatarCache(null, fetcher);
    const uris = await Promise.all(Array.from({ length: 20 }, (_, i) => cache.get(`u${i}@example.com`)));
    expect(uris.every(u => u?.startsWith('data:image/png'))).toBe(true);
    expect(peak).toBe(6);
  });

  it('persists to disk so a fresh instance avoids the network', async () => {
    const { fetcher: f1, calls: c1 } = makeFetcher();
    const first = new AvatarCache(tmpDir, f1);
    await first.get('alice@example.com');
    expect(c1).toHaveLength(1);

    const { fetcher: f2, calls: c2 } = makeFetcher();
    const second = new AvatarCache(tmpDir, f2);
    const uri = await second.get('alice@example.com');

    expect(uri).toMatch(/^data:image\/png;base64,/);
    expect(c2).toHaveLength(0); // served from disk, no fetch
  });

  it('generates a local avatar when the server has none, and caches only that fact on disk', async () => {
    const calls: string[] = [];
    const missing: AvatarFetcher = async (url) => { calls.push(url); return 'missing'; };

    const uri = await new AvatarCache(tmpDir, missing).get('nobody@example.com');
    expect(uri).toBe(localAvatar('nobody@example.com', AVATAR_SIZE));

    // The disk holds a marker, not the image, so a redesign shows up at once.
    const [name] = await fs.readdir(tmpDir);
    expect(await fs.readFile(path.join(tmpDir, name), 'utf8')).toBe('missing');

    // A fresh instance (new window) serves it from disk without asking again.
    expect(await new AvatarCache(tmpDir, missing).get('nobody@example.com')).toBe(uri);
    expect(calls).toHaveLength(1);
  });

  it('redraws a generated avatar that an older version stored as an SVG', async () => {
    const { fetcher, calls } = makeFetcher();
    const hash = createHash('md5').update('nobody@example.com').digest('hex');
    await fs.writeFile(
      path.join(tmpDir, `${hash}-${AVATAR_SIZE}-v2`),
      'data:image/svg+xml;base64,T0xEIERFU0lHTg==',
      'utf8',
    );

    const uri = await new AvatarCache(tmpDir, fetcher).get('nobody@example.com');

    expect(uri).toBe(localAvatar('nobody@example.com', AVATAR_SIZE));
    expect(calls).toHaveLength(0); // still a fresh entry: no network
  });

  it('ignores and prunes cache files written by an older version', async () => {
    const { fetcher, calls } = makeFetcher();
    const hash = createHash('md5').update('old@example.com').digest('hex');
    // A fresh pre-v2 entry (Gravatar's d=retro image) and an even older per-size one.
    await fs.writeFile(path.join(tmpDir, `${hash}-${AVATAR_SIZE}`), 'data:image/png;base64,OLD', 'utf8');
    await fs.writeFile(path.join(tmpDir, `${hash}-20`), 'data:image/png;base64,OLDER', 'utf8');

    const uri = await new AvatarCache(tmpDir, fetcher).get('old@example.com');

    expect(uri).not.toBe('data:image/png;base64,OLD');
    expect(calls).toHaveLength(1);
    expect(await fs.readdir(tmpDir)).toEqual([`${hash}-${AVATAR_SIZE}-v2`]);
  });

  it('shows the generated avatar when the fetch fails with nothing cached, and asks again next time', async () => {
    let calls = 0;
    const failing: AvatarFetcher = async () => { calls++; return null; };
    const cache = new AvatarCache(null, failing);

    expect(await cache.get('alice@example.com')).toBe(localAvatar('alice@example.com', AVATAR_SIZE));
    await cache.get('alice@example.com');
    expect(calls).toBe(2);
  });

  it('re-fetches once a cached entry exceeds its TTL', async () => {
    const { fetcher: f1 } = makeFetcher();
    await new AvatarCache(tmpDir, f1).get('alice@example.com');

    // Age the cached file well past any reasonable TTL.
    const [name] = await fs.readdir(tmpDir);
    const old = new Date(Date.now() - 1000 * 60 * 60 * 24 * 365);
    await fs.utimes(path.join(tmpDir, name), old, old);

    const { fetcher: f2, calls: c2 } = makeFetcher();
    const uri = await new AvatarCache(tmpDir, f2).get('alice@example.com');

    expect(uri).toMatch(/^data:image\/png;base64,/);
    expect(c2).toHaveLength(1); // stale -> re-fetched
  });

  it('serves the stale cached copy when a refresh fails', async () => {
    const { fetcher: f1 } = makeFetcher();
    await new AvatarCache(tmpDir, f1).get('alice@example.com');

    const [name] = await fs.readdir(tmpDir);
    const old = new Date(Date.now() - 1000 * 60 * 60 * 24 * 365);
    await fs.utimes(path.join(tmpDir, name), old, old);

    const failing: AvatarFetcher = async () => null;
    const uri = await new AvatarCache(tmpDir, failing).get('alice@example.com');

    expect(uri).toMatch(/^data:image\/png;base64,/); // stale copy, not null
  });

  it('prunes the disk cache so it does not grow unbounded', async () => {
    const { fetcher } = makeFetcher();
    const cache = new AvatarCache(tmpDir, fetcher, { maxDiskEntries: 2 });

    await cache.get('a@example.com');
    await cache.get('b@example.com');
    await cache.get('c@example.com');
    await cache.get('d@example.com');

    const files = await fs.readdir(tmpDir);
    expect(files.length).toBeLessThanOrEqual(2);
  });

  it('falls back to image/png when the fetcher reports no content type', async () => {
    const fetcher: AvatarFetcher = async () => ({ data: Buffer.from([1, 2, 3]), contentType: '' });
    const cache = new AvatarCache(null, fetcher);

    const uri = await cache.get('alice@example.com');

    expect(uri).toMatch(/^data:image\/png;base64,/);
  });

  it('evicts the least-recently-used entry once memory exceeds its cap', async () => {
    // MAX_MEMORY_ENTRIES is 500; the 501st distinct avatar evicts the oldest.
    const { fetcher, calls } = makeFetcher();
    const cache = new AvatarCache(null, fetcher); // memory-only, no disk

    for (let i = 0; i <= 500; i++) await cache.get(`u${i}@example.com`);
    expect(calls).toHaveLength(501);

    // u0 was the oldest and was evicted when u500 pushed the map past the cap,
    // so requesting it again re-fetches.
    await cache.get('u0@example.com');
    expect(calls).toHaveLength(502);

    // A recently-used entry is still served from memory (no extra fetch).
    await cache.get('u500@example.com');
    expect(calls).toHaveLength(502);
  });

  it('still returns the avatar when the best-effort disk write fails', async () => {
    // Point the cache dir at an existing *file* so mkdir/writeFile throw; the
    // write is best-effort and must not stop the avatar from being served.
    const filePath = path.join(tmpDir, 'not-a-directory');
    await fs.writeFile(filePath, 'x');

    const { fetcher, calls } = makeFetcher();
    const cache = new AvatarCache(filePath, fetcher);

    const uri = await cache.get('alice@example.com');

    expect(uri).toMatch(/^data:image\/png;base64,/);
    expect(calls).toHaveLength(1);
  });
});

describe('avatarUrl', () => {
  it('uses Gravatar for ordinary emails', () => {
    expect(avatarUrl('alice@example.com')).toMatch(/^https:\/\/www\.gravatar\.com\/avatar\/[0-9a-f]{32}\?s=96&d=404$/);
  });

  it('uses the GitHub account avatar for id+login noreply emails', () => {
    expect(avatarUrl('583231+octocat@users.noreply.github.com'))
      .toBe(`https://avatars.githubusercontent.com/u/583231?s=${AVATAR_SIZE}&v=4`);
  });

  it('uses the GitHub login for legacy noreply emails without an id', () => {
    expect(avatarUrl('octocat@users.noreply.github.com'))
      .toBe(`https://avatars.githubusercontent.com/octocat?s=${AVATAR_SIZE}&v=4`);
  });

  it('does not treat look-alike domains as GitHub', () => {
    expect(avatarUrl('1+x@users.noreply.github.com.evil.test')).toContain('gravatar.com');
    expect(avatarUrl('1+x@noreply.github.com')).toContain('gravatar.com');
  });
});
