import { afterEach, describe, expect, it, vi } from 'vitest';
import { LONGEST_WAIT_MS, NetworkTurns } from '../network-turns';

/** Work that ends when told to. */
function held() {
  let end = () => {};
  let fail = (_err: Error) => {};
  const work = new Promise<void>((resolve, reject) => { end = resolve; fail = reject; });
  return { run: vi.fn(() => work), end: () => end(), fail: (err: Error) => fail(err) };
}

afterEach(() => { vi.useRealTimers(); });

describe('NetworkTurns', () => {
  it('lets the user\'s command wait for a background fetch, also a failing one', async () => {
    const fetching = held();
    const background = new NetworkTurns('a').inBackground(fetching.run).catch(() => 'failed');
    const push = vi.fn(async () => 'pushed');
    const pushing = new NetworkTurns('a').forUser(push);
    const elsewhere = vi.fn(async () => {});
    await new NetworkTurns('b').forUser(elsewhere);
    expect(elsewhere).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    fetching.fail(new Error('offline'));
    expect(await background).toBe('failed');
    expect(await pushing).toBe('pushed');
  });

  it('doesn\'t let it wait for one that is stuck', async () => {
    vi.useFakeTimers();
    const fetching = held();
    const background = new NetworkTurns('a').inBackground(fetching.run);
    const push = vi.fn(async () => {});
    const pushing = new NetworkTurns('a').forUser(push);
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    expect(push).toHaveBeenCalled();
    fetching.end();
    await Promise.all([background, pushing]);
  });

  it('leaves out a background fetch while another command runs', async () => {
    const turns = new NetworkTurns('a');
    const push = held();
    const pushing = turns.forUser(push.run);
    const fetch = vi.fn(async () => {});
    expect(await turns.inBackground(fetch)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    push.end();
    await pushing;
    expect(await turns.inBackground(fetch)).toBe(true);
  });
});
