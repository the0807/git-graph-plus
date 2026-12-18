import { describe, it, expect } from 'vitest';
import { mapLimit, createLimiter } from '../map-limit';

describe('mapLimit', () => {
  it('starts no more calls once one has failed', async () => {
    const started: number[] = [];
    await expect(mapLimit([0, 1, 2, 3, 4, 5], 2, async (n) => {
      started.push(n);
      await Promise.resolve();
      if (n === 1) throw new Error('boom');
      return n;
    })).rejects.toThrow('boom');
    await new Promise(r => setTimeout(r, 10));
    expect(started.length).toBeLessThan(6);
  });

  it('keeps input order', async () => {
    const out = await mapLimit([30, 10, 20], 2, async (ms, i) => {
      await new Promise(r => setTimeout(r, ms));
      return i;
    });
    expect(out).toEqual([0, 1, 2]);
  });

  it('never runs more than `limit` calls at once', async () => {
    let active = 0, peak = 0;
    await mapLimit(Array.from({ length: 20 }, (_, i) => i), 3, async () => {
      peak = Math.max(peak, ++active);
      await new Promise(r => setTimeout(r, 1));
      active--;
    });
    expect(peak).toBe(3);
  });

  it('handles an empty list', async () => {
    expect(await mapLimit([], 4, async () => 1)).toEqual([]);
  });

  it('rejects when a call rejects', async () => {
    await expect(mapLimit([1, 2], 2, async n => { if (n === 2) throw new Error('boom'); return n; })).rejects.toThrow('boom');
  });
});

describe('createLimiter', () => {
  it('never runs more than `limit` calls at once, including calls that arrive later', async () => {
    const run = createLimiter(2);
    let active = 0, peak = 0;
    const task = () => run(async () => {
      peak = Math.max(peak, ++active);
      await new Promise(r => setTimeout(r, 1));
      active--;
    });
    const first = Array.from({ length: 5 }, task);
    await first[0];
    const late = [task(), task()];
    await Promise.all([...first, ...late]);
    expect(peak).toBe(2);
  });

  it('frees the slot when a call rejects', async () => {
    const run = createLimiter(1);
    await expect(run(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await run(async () => 7)).toBe(7);
  });
});
