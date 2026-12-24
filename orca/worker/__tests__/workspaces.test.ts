import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findOrcaCli, OrcaCliError, orcaCli, type OrcaCli } from '../orca-cli';
import { samePlace } from '../place';
import { Workspaces } from '../workspaces';
import { fakeOrca } from './fake-orca';

const cli = (change: Partial<OrcaCli> = {}): OrcaCli => ({
  sshHosts: async () => [{ id: 't1', name: 'web' }],
  environments: async () => [{ id: 'env 1', sshTarget: 't1' }, { id: 'wsl:ubuntu', sshTarget: null }],
  worktrees: async env => (env === 'env 1' ? [{ id: 'r::/srv/a', path: '/srv/a' }, { id: 'r::/srv/b', path: '/srv/b' }] : []),
  ...change,
});
const LISTED = [
  { id: 'w1', path: '/srv/a', hostId: null }, { id: 'w2', path: '/srv/l', hostId: 'local' }, { id: 'w3', path: '/srv/a', hostId: 'ssh:t2' },
  { id: 'w4', path: '/srv/c', hostId: 'runtime:env%201' }, { id: 'w5', path: '/srv/w', hostId: 'runtime:wsl%3Aubuntu' },
];
const listed = (from: OrcaCli) => new Workspaces(fakeOrca(LISTED).api, from);

describe('Workspaces', () => {
  it('does not run the CLI for a workspace on this computer', async () => {
    const run = vi.fn(() => Promise.reject(new OrcaCliError('no CLI')));
    const workspaces = listed({ sshHosts: run, environments: run, worktrees: run });
    expect(await workspaces.byId('w1')).toEqual({ id: 'w1', place: { host: 'local', folder: '/srv/a' } });
    expect(await workspaces.at({ host: 'local', folder: '/srv/l' })).toMatchObject({ id: 'w2' });
    expect(await workspaces.at({ host: 'local', folder: '/srv/x' })).toBeNull();
    expect((await workspaces.on('local')).map(w => w.id)).toEqual(['w1', 'w2']);
    expect(await workspaces.byId('w3')).toMatchObject({ place: { host: 'ssh:t2' } });
    expect(run).not.toHaveBeenCalled();
    await expect(workspaces.byId('other')).rejects.toThrow(OrcaCliError);
  });

  it('finds a workspace that workspace.list leaves out', async () => {
    const workspaces = listed(cli());
    const found = { id: 'r::/srv/b', place: { host: 'ssh:t1', folder: '/srv/b' } };
    expect(await workspaces.byId('r::/srv/b')).toEqual(found);
    expect(await workspaces.at({ host: 'ssh:t1', folder: '/srv/b' })).toEqual(found);
    expect(await workspaces.at({ host: 'ssh:t2', folder: '/srv/b' })).toBeNull();
    expect((await workspaces.on('ssh:t1')).map(w => w.id)).toEqual(['w4', 'r::/srv/a', 'r::/srv/b']);
    expect(await workspaces.byId('nope')).toBeNull();
  });

  it('names the server of a paired one that Orca lists itself, and no other', async () => {
    const workspaces = listed(cli());
    expect(await workspaces.byId('w4')).toEqual({ id: 'w4', place: { host: 'ssh:t1', folder: '/srv/c' } });
    expect(await workspaces.byId('w5')).toEqual({ id: 'w5', place: null });
  });

  it('goes on with the ones Orca lists when the CLI fails', async () => {
    const fails = () => Promise.reject(new OrcaCliError('no CLI'));
    const workspaces = new Workspaces(fakeOrca(LISTED.slice(0, 3)).api, { sshHosts: fails, environments: fails, worktrees: fails });
    expect((await workspaces.on('ssh:t2')).map(w => w.id)).toEqual(['w3']);
    await expect(workspaces.on('ssh:t1')).rejects.toThrow('no CLI');
  });

  it('finds one in WSL or on a paired server, which has no place', async () => {
    const workspaces = listed(cli({ worktrees: async env => (env === 'wsl:ubuntu' ? [{ id: 'r::/home/a', path: '/home/a' }] : []) }));
    expect(await workspaces.byId('r::/home/a')).toEqual({ id: 'r::/home/a', place: null });
  });

  it('does not wait for the other servers once it is found', async () => {
    const workspaces = listed(cli({
      worktrees: env => (env === 'env 1' ? Promise.resolve([{ id: 'x', path: '/x' }]) : new Promise(() => {})),
    }));
    expect(await workspaces.byId('x')).toMatchObject({ place: { host: 'ssh:t1' } });
  });

  it('is not held up by one server that does not answer', async () => {
    const workspaces = listed(cli({
      environments: async () => [{ id: 'off', sshTarget: 't9' }, { id: 'env 1', sshTarget: 't1' }],
      worktrees: async env => (env === 'off' ? Promise.reject(new OrcaCliError('off')) : [{ id: 'x', path: '/x' }]),
    }));
    expect(await workspaces.byId('x')).toMatchObject({ place: { host: 'ssh:t1' } });
    await expect(workspaces.byId('nope')).rejects.toThrow('off');
  });
});

describe('samePlace', () => {
  it('tells hosts and, on a server, names by case apart', () => {
    const at = (host: string, folder: string) => ({ host, folder });
    expect(samePlace(at('ssh:1', '/a/'), at('ssh:1', '/a'))).toBe(true);
    expect(samePlace(at('ssh:1', '/a'), at('ssh:2', '/a'))).toBe(false);
    expect(samePlace(at('ssh:1', '/A'), at('ssh:1', '/a'))).toBe(false);
    expect(samePlace(at('local', '/a'), at('ssh:1', '/a'))).toBe(false);
  });
});

describe('orcaCli', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ggp-cli-')); mkdirSync(join(dir, 'bin')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

  it('is the one of the running Orca, by its name on each platform', () => {
    const env = { ORCA_APP_RESOURCES_PATH: dir };
    expect(findOrcaCli(env, 'darwin')).toBeNull();
    for (const name of ['orca', 'orca-ide', 'orca.exe']) writeFileSync(join(dir, 'bin', name), '');
    expect(findOrcaCli(env, 'darwin')).toBe(join(dir, 'bin', 'orca'));
    expect(findOrcaCli(env, 'linux')).toBe(join(dir, 'bin', 'orca-ide'));
    expect(findOrcaCli(env, 'win32')).toBe(join(dir, 'bin', 'orca.exe'));
    expect(findOrcaCli({}, 'darwin')).toBeNull();
  });

  it('is found through Electron when Orca does not name its folder', () => {
    writeFileSync(join(dir, 'bin', 'orca.exe'), '');
    expect(findOrcaCli({}, 'win32', dir)).toBe(join(dir, 'bin', 'orca.exe'));
    expect(findOrcaCli({ ORCA_APP_RESOURCES_PATH: dir }, 'win32', join(dir, 'other'))).toBe(join(dir, 'bin', 'orca.exe'));
  });

  it.skipIf(process.platform === 'win32')('reads what it prints', async () => {
    const command = join(dir, 'bin', 'orca');
    writeFileSync(command, `#!/bin/sh
case "$*" in
'host list --json') echo '{"ok":true,"result":{"hosts":[{"kind":"local","id":"local","name":"x"},{"kind":"ssh","id":"t1","name":"web"}]}}' ;;
'environment list --json') echo '{"ok":true,"result":{"environments":[{"id":"e1","orcadDeployment":{"sshTargetId":"t1"}},{"id":"e2"}]}}' ;;
'worktree list --environment e1 --json') echo '{"ok":true,"result":{"worktrees":[{"id":"r::/a","path":"/a"}]}}' ;;
*) echo '{"ok":false,"error":{"message":"not reachable"}}'; exit 1 ;;
esac
`);
    chmodSync(command, 0o755);
    const run = orcaCli(command);
    expect(await run.sshHosts()).toEqual([{ id: 't1', name: 'web' }]);
    expect(await run.environments()).toEqual([{ id: 'e1', sshTarget: 't1' }, { id: 'e2', sshTarget: null }]);
    expect(await run.worktrees('e1')).toEqual([{ id: 'r::/a', path: '/a' }]);
    await expect(run.worktrees('e2')).rejects.toThrow('not reachable');
    await expect(orcaCli(join(dir, 'none')).sshHosts()).rejects.toThrow(OrcaCliError);
    await expect(orcaCli(null).sshHosts()).rejects.toThrow(OrcaCliError);
  });
});
