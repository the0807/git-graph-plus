import { describe, it, expect, vi } from 'vitest';
import { LfsCache, type LfsSource } from '../lfs-cache';

const file = { oid: 'o1', path: 'a.bin' };
const lock = { path: 'a.bin', owner: 'alice', id: 'L1' };

function source(files = [file]): LfsSource & { lfsLsFiles: ReturnType<typeof vi.fn>; lfsLocks: ReturnType<typeof vi.fn> } {
  return { lfsLsFiles: vi.fn(async () => files), lfsLocks: vi.fn(async () => [lock]) };
}

describe('LfsCache', () => {
  it('reuses the answer until asked fresh', async () => {
    const cache = new LfsCache();
    const s = source();
    expect(await cache.get(s)).toEqual({ files: [file], locks: [lock] });
    await cache.get(s);
    expect(s.lfsLsFiles).toHaveBeenCalledTimes(1);
    await cache.get(s, true);
    expect(s.lfsLsFiles).toHaveBeenCalledTimes(2);
    expect(s.lfsLocks).toHaveBeenCalledTimes(2);
  });

  it('never asks the lock server for a repo without LFS files', async () => {
    const s = source([]);
    expect(await new LfsCache().get(s)).toEqual({ files: [], locks: [] });
    expect(s.lfsLocks).not.toHaveBeenCalled();
  });

  it('re-reads only the files after a working-tree change, and everything after another change', async () => {
    const cache = new LfsCache();
    const s = source();
    await cache.get(s);
    cache.onRepoChanged('status');
    await cache.get(s);
    expect(s.lfsLsFiles).toHaveBeenCalledTimes(2);
    expect(s.lfsLocks).toHaveBeenCalledTimes(1);
    cache.onRepoChanged('refs');
    await cache.get(s);
    expect(s.lfsLocks).toHaveBeenCalledTimes(2);
  });

  it('reads again for another repository, and after a failure', async () => {
    const cache = new LfsCache();
    const a = source();
    const b = source();
    await cache.get(a);
    await cache.get(b);
    expect(b.lfsLsFiles).toHaveBeenCalledTimes(1);
    b.lfsLsFiles.mockRejectedValueOnce(new Error('boom'));
    await expect(cache.get(b, true)).rejects.toThrow('boom');
    await cache.get(b);
    expect(b.lfsLsFiles).toHaveBeenCalledTimes(3);
  });
});
