import { describe, it, expect } from 'vitest';
import { pathBatches } from '../path-batches';

describe('pathBatches', () => {
  it('keeps a short list in one batch', () => {
    expect(pathBatches(['a', 'b'])).toEqual([['a', 'b']]);
    expect(pathBatches([])).toEqual([]);
  });

  it('splits a long list in order, each batch under the limit', () => {
    const paths = Array.from({ length: 1000 }, (_, i) => `dir/file-${i}.txt`);
    const batches = pathBatches(paths);
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.flat()).toEqual(paths);
    for (const b of batches) expect(b.join(' ').length).toBeLessThanOrEqual(8000);
  });

  it('gives a path longer than the limit a batch of its own', () => {
    const long = 'x'.repeat(9000);
    expect(pathBatches(['a', long, 'b'])).toEqual([['a'], [long], ['b']]);
  });
});
