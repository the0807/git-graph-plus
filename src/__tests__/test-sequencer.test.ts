import { describe, expect, it } from 'vitest';
import { estimateSeconds, splitEvenly } from './test-sequencer';

describe('splitEvenly', () => {
  const files = [1, 21, 3, 13, 0, 15, 2, 15, 14, 0, 5].map((seconds, i) => ({ item: `f${i}`, path: `f${i}`, seconds }));

  it('puts every file in exactly one shard, whatever their order', () => {
    const shards = splitEvenly(files, 3);
    expect(shards.flat().sort()).toEqual(files.map(f => f.item).sort());
    expect(splitEvenly([...files].reverse(), 3)).toEqual(shards);
  });

  it('gives each shard about the same time', () => {
    const seconds = splitEvenly(files, 3).map(shard => shard.reduce((sum, item) => sum + files.find(f => f.item === item)!.seconds, 0));
    expect(Math.max(...seconds) - Math.min(...seconds)).toBeLessThanOrEqual(3);
  });
});

describe('estimateSeconds', () => {
  it('knows the slow files on every platform', () => {
    const slow = 'D:\\a\\src\\git\\__tests__\\integration\\basic.integration.test.ts';
    expect(estimateSeconds(slow, 30_000)).toBeCloseTo(12);
    expect(estimateSeconds(slow.replace('basic', 'git-flow'), 10)).toBe(15);
    expect(estimateSeconds('/a/webview-ui/src/lib/__tests__/x.test.ts', 30_000)).toBeLessThan(1);
  });
});
