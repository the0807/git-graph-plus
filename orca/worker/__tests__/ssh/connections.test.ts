import { describe, expect, it, vi } from 'vitest';
import { localRepoHost } from '../../../../src/git/local-repo-host';
import { Connections } from '../../ssh/connections';

const connection = (id: string) => ({ host: { ...localRepoHost, id }, dispose: vi.fn() });

describe('Connections', () => {
  it('connects once for callers at the same time', async () => {
    const connections = new Connections();
    const connect = vi.fn(async () => connection('a'));
    const [one, two] = await Promise.all([connections.get('a', connect), connections.get('a', connect)]);
    expect(one).toBe(two);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('connects again after a failure', async () => {
    const connections = new Connections();
    await expect(connections.get('a', () => Promise.reject(new Error('down')))).rejects.toThrow('down');
    expect((await connections.get('a', async () => connection('a'))).id).toBe('a');
  });

  it('closes only the one it is asked to, and all at the end', async () => {
    const connections = new Connections();
    const [a, b] = [connection('a'), connection('b')];
    connections.set('a', a);
    connections.set('b', b);
    connections.close('a');
    await vi.waitFor(() => expect(a.dispose).toHaveBeenCalled());
    expect(b.dispose).not.toHaveBeenCalled();
    connections.dispose();
    await vi.waitFor(() => expect(b.dispose).toHaveBeenCalled());
  });
});
