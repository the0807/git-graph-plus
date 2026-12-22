import { describe, it, expect, vi } from 'vitest';
import { randomBytes } from 'crypto';
import { PostQueue, WorkerChannel } from '../../worker/channel';
import type { Chunk } from '../../worker/protocol';
import { FrameReceiver } from '../receiver';

function sent(...messages: unknown[]): Chunk[] {
  const chunks: Chunk[] = [];
  const channel = new WorkerChannel('s', new PostQueue(sent => { chunks.push(...JSON.parse(JSON.stringify(sent)) as Chunk[]); }));
  messages.forEach(m => channel.send(m));
  return chunks;
}

function receiver() {
  const delivered: unknown[] = [];
  const onGap = vi.fn();
  return { delivered, onGap, frame: new FrameReceiver(m => { delivered.push(m); }, onGap) };
}

const large = () => randomBytes(400_000).toString('hex');

describe('FrameReceiver', () => {
  it('delivers messages in the order they were sent', async () => {
    const messages = [large(), 'small', large(), { type: 'last' }];
    const r = receiver();
    sent(...messages).forEach(c => r.frame.receive(c));
    await vi.waitFor(() => expect(r.delivered).toHaveLength(4));
    expect(r.delivered).toEqual(messages);
    expect(r.onGap).not.toHaveBeenCalled();
  });

  it.each([['plain', 1], ['compressed', 5_000]])('keeps text intact: %s', async (_name, times) => {
    const message = { text: '한글 😀 "따옴표" \\ \n\t\u0000 \ud800 end'.repeat(times) };
    const r = receiver();
    sent(message).forEach(c => r.frame.receive(c));
    await vi.waitFor(() => expect(r.delivered).toEqual([message]));
  });

  it('reports a lost message once and delivers nothing after it', async () => {
    const r = receiver();
    sent('1', '2', '3', '4').filter(c => c.seq !== 2).forEach(c => r.frame.receive(c));
    await vi.waitFor(() => expect(r.delivered).toEqual(['1']));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(r.delivered).toEqual(['1']);
    expect(r.onGap).toHaveBeenCalledOnce();
  });

  it('reports a lost part of a message', async () => {
    const r = receiver();
    sent(large(), 'next').filter(c => c.index !== 1).forEach(c => r.frame.receive(c));
    await vi.waitFor(() => expect(r.onGap).toHaveBeenCalledOnce());
    expect(r.delivered).toEqual([]);
  });

  it('reports a message it cannot unpack', async () => {
    const r = receiver();
    r.frame.receive({ session: 's', seq: 1, index: 0, total: 1, gzip: true, part: 'bm90IGd6aXA=' });
    await vi.waitFor(() => expect(r.onGap).toHaveBeenCalledOnce());
    expect(r.delivered).toEqual([]);
  });
});
