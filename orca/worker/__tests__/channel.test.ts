import { describe, it, expect, vi, afterEach } from 'vitest';
import { randomBytes } from 'crypto';
import { PostQueue, WorkerChannel } from '../channel';
import { REQUEST_CHUNK_CHARS, splitText, type Chunk } from '../protocol';

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

function channel() {
  const posted: Chunk[] = [];
  const posts: Chunk[][] = [];
  const queue = new PostQueue(chunks => { posts.push(chunks); posted.push(...chunks); });
  return { posted, posts, queue, channel: new WorkerChannel('s', queue) };
}

afterEach(() => { vi.useRealTimers(); });

describe('WorkerChannel', () => {
  it('sends a small message as one plain chunk', () => {
    const c = channel();
    c.channel.send({ type: 'a' });
    expect(c.posted).toEqual([{ session: 's', seq: 1, index: 0, total: 1, gzip: false, part: '{"type":"a"}' }]);
  });

  it('compresses above 60,000 bytes and keeps each post under 256 KiB', () => {
    const c = channel();
    c.channel.send({ text: randomBytes(1_000_000).toString('hex') });
    expect(c.posted.length).toBeGreaterThan(1);
    expect(c.posted.every(p => p.gzip && p.total === c.posted.length)).toBe(true);
    expect(Math.max(...c.posted.map(bytes))).toBeLessThan(256 * 1024);
  });

  it('keeps an uncompressed post of nothing but quotes under 256 KiB', () => {
    const c = channel();
    c.channel.send('"'.repeat(29_990));
    expect(c.posted).toHaveLength(1);
    expect(c.posted[0].gzip).toBe(false);
    expect(bytes(c.posted[0])).toBeLessThan(256 * 1024);
  });

  it('counts bytes, not characters, against the limit', () => {
    const c = channel();
    c.channel.send('한'.repeat(25_000));
    expect(c.posted[0].gzip).toBe(true);
  });
});

describe('PostQueue', () => {
  const chunk = (seq: number): Chunk => ({ session: 's', seq, index: 0, total: 1, gzip: false, part: '' });

  it('posts at most 180 times in any 10 seconds, in order', () => {
    vi.useFakeTimers();
    const times: number[] = [];
    const seqs: number[] = [];
    const queue = new PostQueue(chunks => { times.push(Date.now()); seqs.push(...chunks.map(c => c.seq)); });
    // Too large to share a post.
    for (let i = 1; i <= 400; i++) queue.push({ ...chunk(i), gzip: true, part: 'x'.repeat(200_000) });
    vi.advanceTimersByTime(60_000);
    expect(seqs).toEqual(Array.from({ length: 400 }, (_, i) => i + 1));
    expect(Math.max(...times.map(t => times.filter(u => u >= t && u < t + 10_000).length))).toBeLessThanOrEqual(180);
  });

  it('does not hold an answer back behind many small messages', () => {
    vi.useFakeTimers();
    const c = channel();
    for (let i = 0; i < 1_000; i++) c.channel.send({ type: 'avatarData', payload: { email: `u${i}@x`, dataUri: '"'.repeat(500) } });
    c.channel.send({ type: 'details' });
    vi.advanceTimersByTime(1_000);
    expect(c.posted.at(-1)?.part).toBe('{"type":"details"}');
    expect(Math.max(...c.posts.map(bytes))).toBeLessThan(256 * 1024);
  });

  it('drops only the waiting chunks of a closed session, and keeps counting its posts', () => {
    vi.useFakeTimers();
    const c = channel();
    for (let i = 1; i <= 200; i++) c.queue.push(chunk(i));
    const before = c.posts.length;
    expect(before).toBeLessThan(180);
    c.queue.drop('s');
    c.queue.push({ ...chunk(1), session: 'next' });
    expect(c.posts).toHaveLength(before);
    vi.advanceTimersByTime(10_000);
    expect(c.posts.slice(before)).toEqual([[{ ...chunk(1), session: 'next' }]]);
  });
});

describe('request chunks', () => {
  it.each([['Korean', '한'], ['backslashes', '\\'], ['emoji', '😀']])('stay under 64 KiB: %s', (_name, char) => {
    const text = JSON.stringify(char.repeat(100_000));
    const parts = splitText(text, REQUEST_CHUNK_CHARS);
    expect(parts.join('')).toBe(text);
    const largest = Math.max(...parts.map((part, index) => bytes({ session: 'x'.repeat(36), seq: 99999, index, total: parts.length, gzip: false, part })));
    expect(largest).toBeLessThan(64 * 1024);
  });
  it('sends an empty text as one part', () => {
    expect(splitText('', 10)).toEqual(['']);
  });
});
