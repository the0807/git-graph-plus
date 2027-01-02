import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localRepoHost } from '../../../../src/git/local-repo-host';
import type { RepoHost } from '../../../../src/git/repo-host';
import type { JsonValue, StorageApi } from '../../orca-api';
import type { ServerConnection } from '../../ssh/connections';
import { FolderNotOnServerError, ServerNotChosenError, Servers } from '../../ssh/servers';
import { stayingProgram, type StayingProgram } from './test-shell';

const FOLDER = '/srv/repo';
let stored: Map<string, JsonValue>;
let storage: StorageApi;
let connections: { alias: string; dispose: ReturnType<typeof vi.fn> }[];
let failure: Error | null;
let folders: string[];
let statFailure: Error | null;
const connect = vi.fn(async (id: string, alias: string): Promise<ServerConnection> => {
  await Promise.resolve();
  if (failure) throw failure;
  const dispose = vi.fn();
  connections.push({ alias, dispose });
  const host: RepoHost = { ...localRepoHost, id, stat: async path => { if (statFailure) throw statFailure; return folders.includes(path) ? { size: 0, mtimeMs: 0, isSymbolicLink: false } : null; } };
  return { host, dispose };
});
const open = (nameOf: (id: string) => Promise<string | null> = async () => null) =>
  Servers.load(storage, { aliases: async () => ['web', 'db'], nameOf, connect });

beforeEach(() => {
  connect.mockClear();
  stored = new Map();
  connections = [];
  failure = null;
  folders = [FOLDER];
  statFailure = null;
  storage = {
    get: async key => stored.get(key) ?? null, set: async (key, value) => { stored.set(key, value); },
    delete: async key => { stored.delete(key); }, keys: async () => [...stored.keys()],
  };
});

describe('Servers', () => {
  it('does not connect before the user has chosen, whatever it suggests', async () => {
    const servers = await open(async () => 'db');
    expect(await servers.choices('ssh:1')).toEqual({ kind: 'ssh', aliases: ['web', 'db'], suggested: 'db', chosen: null });
    await expect(servers.host('ssh:1')).rejects.toThrow(ServerNotChosenError);
    expect(connect).not.toHaveBeenCalled();
  });

  it('suggests only a server of the list', async () => {
    expect(await (await open(async () => 'dev@10.0.0.1:22')).choices('ssh:1')).toMatchObject({ suggested: null });
    expect(await (await open(() => Promise.reject(new Error('no CLI')))).choices('ssh:1')).toMatchObject({ aliases: ['web', 'db'], suggested: null });
  });

  it('refuses one that is not in the list', async () => {
    const servers = await open();
    for (const alias of ['-oProxyCommand=touch x', 'other']) await expect(servers.choose('ssh:1', alias, FOLDER)).rejects.toThrow();
    expect(connect).not.toHaveBeenCalled();
  });

  it('keeps the newest choice, however long an earlier one takes', async () => {
    const servers = await open();
    for (const overtake of [() => servers.choose('ssh:1', 'db', FOLDER), () => servers.forget('ssh:1')]) {
      const made = connections.length;
      const connectNow = connect.getMockImplementation()!;
      let arrive = () => {};
      const arrived = new Promise<void>(resolve => { arrive = resolve; });
      connect.mockImplementationOnce(async (id, alias) => { await arrived; return connectNow(id, alias); });
      const first = servers.choose('ssh:1', 'web', FOLDER);
      await overtake();
      const after = stored.get('sshServers');
      arrive();
      await expect(first).rejects.toThrow();
      expect(connections.slice(made).find(({ alias }) => alias === 'web')!.dispose).toHaveBeenCalled();
      expect(stored.get('sshServers')).toEqual(after);
    }
    expect(stored.get('sshServers')).toEqual({});
  });

  it('keeps an earlier choice when a later one fails meanwhile', async () => {
    const servers = await open();
    const connectNow = connect.getMockImplementation()!;
    let arrive = () => {};
    const arrived = new Promise<void>(resolve => { arrive = resolve; });
    connect.mockImplementationOnce(async (id, alias) => { await arrived; return connectNow(id, alias); });
    const first = servers.choose('ssh:1', 'web', FOLDER);
    connect.mockRejectedValueOnce(new Error('unreachable'));
    await expect(servers.choose('ssh:1', 'db', FOLDER)).rejects.toThrow('unreachable');
    arrive();
    await first;
    expect(stored.get('sshServers')).toEqual({ 'ssh:1': 'web' });
  });

  it('takes any command for a paired server, and keeps it until another one works', async () => {
    const servers = await open();
    const command = 'docker exec -i dev sh';
    expect(await servers.choices('runtime:e1')).toEqual({ kind: 'paired', command: null });
    await servers.choose('runtime:e1', command, FOLDER);
    expect(connect).toHaveBeenCalledExactlyOnceWith('runtime:e1', command, expect.any(AbortSignal));
    await servers.forget('runtime:e1');
    expect(connections[0].dispose).toHaveBeenCalled();
    await expect(servers.host('runtime:e1')).rejects.toThrow(ServerNotChosenError);
    failure = new Error('typo');
    await expect(servers.choose('runtime:e1', 'dcoker', FOLDER)).rejects.toThrow('typo');
    failure = null;
    expect(await servers.choices('runtime:e1')).toEqual({ kind: 'paired', command });
    // Orca was closed before another one was given.
    await (await open()).host('runtime:e1');
    expect(connect).toHaveBeenLastCalledWith('runtime:e1', command, expect.any(AbortSignal));

    await servers.choose('runtime:e1', 'docker exec -i other sh', FOLDER);
    await servers.host('runtime:e1');
    expect(stored.get('sshServers')).toEqual({ 'runtime:e1': 'docker exec -i other sh' });
  });

  it('closes the connection when the folder cannot be looked up', async () => {
    const servers = await open();
    statFailure = new Error('dropped');
    await expect(servers.choose('ssh:1', 'web', FOLDER)).rejects.toThrow('dropped');
    expect(connections[0].dispose).toHaveBeenCalled();
    expect(servers.chosenFor('ssh:1')).toBeNull();
  });

  it('connects once for callers at the same time, and per server', async () => {
    const servers = await open();
    await servers.choose('ssh:1', 'web', FOLDER);
    await servers.choose('ssh:2', 'db', FOLDER);
    const hosts = await Promise.all(['ssh:1', 'ssh:1', 'ssh:2'].map(id => servers.host(id)));
    expect(hosts.map(host => host.id)).toEqual(['ssh:1', 'ssh:1', 'ssh:2']);
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it('tries again after a failed connection', async () => {
    stored.set('sshServers', { 'ssh:1': 'web' });
    const servers = await open();
    failure = new Error('down');
    await expect(Promise.all([servers.host('ssh:1'), servers.host('ssh:1')])).rejects.toThrow('down');
    expect(connect).toHaveBeenCalledTimes(1);
    failure = null;
    expect((await servers.host('ssh:1')).id).toBe('ssh:1');
  });

  it('does not keep a server without the folder', async () => {
    const servers = await open();
    folders = [];
    await expect(servers.choose('ssh:1', 'web', FOLDER)).rejects.toThrow(FolderNotOnServerError);
    expect(connections[0].dispose).toHaveBeenCalled();
    expect(stored.size).toBe(0);
    await expect(servers.host('ssh:1')).rejects.toThrow(ServerNotChosenError);
  });

  it('keeps the choice for the next start', async () => {
    await (await open()).choose('ssh:1', 'web', FOLDER);
    const servers = await open();
    expect(await servers.choices('ssh:1')).toMatchObject({ chosen: 'web' });
    await servers.host('ssh:1');
    expect(connections.map(c => c.alias)).toEqual(['web', 'web']);
  });

  it('lets the user choose again', async () => {
    const servers = await open();
    await servers.choose('ssh:1', 'web', FOLDER);
    await servers.forget('ssh:1');
    expect(connections[0].dispose).toHaveBeenCalled();
    await expect(servers.host('ssh:1')).rejects.toThrow(ServerNotChosenError);
    await servers.choose('ssh:1', 'db', FOLDER);
    expect(stored.get('sshServers')).toEqual({ 'ssh:1': 'db' });
  });

  it('drops a connection that was being made when the choice was taken back', async () => {
    stored.set('sshServers', { 'ssh:1': 'web' });
    const servers = await open();
    const host = servers.host('ssh:1');
    await servers.forget('ssh:1');
    await host.catch(() => {});
    await vi.waitFor(() => expect(connections[0].dispose).toHaveBeenCalled());
  });

  it('closes every connection at the end', async () => {
    const servers = await open();
    await servers.choose('ssh:1', 'web', FOLDER);
    servers.dispose();
    await vi.waitFor(() => expect(connections[0].dispose).toHaveBeenCalled());
  });
});

describe('a command that is still connecting', () => {
  let stays: StayingProgram;
  beforeEach(() => { stays = stayingProgram(); });
  afterEach(() => stays.remove());
  const load = () => Servers.load(storage, { nameOf: async () => null });

  it.each(['given', 'kept', 'forgotten'])('is ended with the servers, or when another is asked for: %s', async how => {
    if (how !== 'given') stored.set('sshServers', { 'runtime:e1': stays.command });
    const servers = await load();
    const connecting = (how === 'given' ? servers.choose('runtime:e1', stays.command, FOLDER) : servers.host('runtime:e1')).then(() => 'connected', () => 'failed');
    await stays.started();
    if (how === 'forgotten') await servers.forget('runtime:e1');
    else servers.dispose();
    await stays.ended();
    expect(await connecting).toBe('failed');
  });
});
