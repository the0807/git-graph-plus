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
  environments: async () => [{ id: 'env 1', name: 'web', host: 'ssh:t1' }, { id: 'wsl:ubuntu', name: 'Ubuntu', host: 'wsl:ubuntu' }, { id: 'mac', name: 'mac', host: 'runtime:mac' }],
  worktrees: async env => (env === 'env 1' ? [{ id: 'r::/srv/a', path: '/srv/a' }, { id: 'r::/srv/b', path: '/srv/b' }] : []),
  showWorktree: async () => true,
  ...change,
});
const LISTED = [
  { id: 'w1', path: '/srv/a', hostId: null }, { id: 'w2', path: '/srv/l', hostId: 'local' }, { id: 'w3', path: '/srv/a', hostId: 'ssh:t2' },
  { id: 'w4', path: '/srv/c', hostId: 'runtime:env%201' }, { id: 'w5', path: '/srv/w', hostId: 'runtime:wsl%3Aubuntu' },
  { id: 'w6', path: '/srv/p', hostId: 'runtime:mac' },
];
const listed = (from: OrcaCli) => new Workspaces(fakeOrca(LISTED).api, from);

describe('Workspaces', () => {
  it('does not run the CLI for a workspace on this computer', async () => {
    const run = vi.fn(() => Promise.reject(new OrcaCliError('no CLI')));
    const workspaces = listed({ sshHosts: run, environments: run, worktrees: run, showWorktree: run });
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
    const found = { id: 'r::/srv/b', place: { host: 'ssh:t1', folder: '/srv/b' }, environment: 'env 1' };
    expect(await workspaces.byId('r::/srv/b')).toEqual(found);
    expect(await workspaces.at({ host: 'ssh:t1', folder: '/srv/b' })).toEqual(found);
    expect(await workspaces.at({ host: 'ssh:t2', folder: '/srv/b' })).toBeNull();
    expect((await workspaces.on('ssh:t1')).map(w => w.id)).toEqual(['w4', 'r::/srv/a', 'r::/srv/b']);
    expect(await workspaces.byId('nope')).toBeNull();
  });

  it('names the server of a paired one that Orca lists itself, and no other', async () => {
    const workspaces = listed(cli());
    expect(await workspaces.byId('w4')).toEqual({ id: 'w4', place: { host: 'ssh:t1', folder: '/srv/c' } });
    const paired = { id: 'w6', place: { host: 'runtime:mac', folder: '/srv/p' } };
    expect(await workspaces.byId('w6')).toEqual(paired);
    expect(await workspaces.at(paired.place)).toEqual(paired);
    expect(await listed(cli({ environments: async () => [] })).byId('w6')).toEqual({ id: 'w6', place: null });
  });

  describe('the place a view file names', () => {
    const inView = (id: string | undefined, from = cli()) => {
      const orca = fakeOrca(LISTED);
      orca.state.focused = id;
      return new Workspaces(orca.api, from);
    };
    const local = { host: 'local', folder: '/srv/a' };

    it('is the one in view when the server itself, or another computer, wrote the file', async () => {
      expect(await inView('w6').placeOfView({ host: 'local', folder: '/srv/p' })).toEqual({ host: 'runtime:mac', folder: '/srv/p' });
      expect(await inView('w2').placeOfView({ host: 'runtime:other', folder: '/srv/l' })).toEqual({ host: 'local', folder: '/srv/l' });
      expect(await inView('w6').placeOfView({ host: 'runtime:other', folder: '/srv/p' })).toEqual({ host: 'runtime:mac', folder: '/srv/p' });
    });

    it('is what the file says when that is open, whatever is in view', async () => {
      const known = { host: 'ssh:t2', folder: '/srv/a' };
      expect(await inView('w1').placeOfView(known)).toEqual(known);
      for (const id of ['w3', 'w6', undefined]) expect(await inView(id).placeOfView(local)).toEqual(local);
      const fails = () => Promise.reject(new OrcaCliError('no CLI'));
      expect(await inView('unlisted', cli({ environments: fails })).placeOfView(local)).toEqual(local);
    });

    it('is nowhere when it is not open', async () => {
      for (const host of ['local', 'runtime:other']) expect(await inView('w6').placeOfView({ host, folder: '/srv/x' })).toBeNull();
    });
  });

  it('goes on with the ones Orca lists when the CLI fails', async () => {
    const fails = () => Promise.reject(new OrcaCliError('no CLI'));
    const workspaces = new Workspaces(fakeOrca(LISTED.slice(0, 3)).api, { sshHosts: fails, environments: fails, worktrees: fails, showWorktree: fails });
    expect((await workspaces.on('ssh:t2')).map(w => w.id)).toEqual(['w3']);
    await expect(workspaces.on('ssh:t1')).rejects.toThrow('no CLI');
  });

  it('finds one in WSL, and one on a paired server', async () => {
    const only = (id: string) => listed(cli({ worktrees: async env => (env === id ? [{ id: 'r::/home/a', path: '/home/a' }] : []) }));
    expect(await only('wsl:ubuntu').byId('r::/home/a')).toEqual({ id: 'r::/home/a', place: { host: 'wsl:ubuntu', folder: '/home/a' } });
    const paired = { id: 'r::/home/a', place: { host: 'runtime:mac', folder: '/home/a' }, environment: 'mac' };
    expect(await only('mac').byId('r::/home/a')).toEqual(paired);
    expect(await only('mac').at(paired.place)).toEqual(paired);
  });

  it('needs no CLI for one in WSL that Orca lists', async () => {
    const fails = () => Promise.reject(new OrcaCliError('no CLI'));
    const workspaces = new Workspaces(fakeOrca([LISTED[1], LISTED[4]]).api, { sshHosts: fails, environments: fails, worktrees: fails, showWorktree: fails });
    const place = { host: 'wsl:ubuntu', folder: '/srv/w' };
    expect(await workspaces.byId('w5')).toEqual({ id: 'w5', place });
    expect(await workspaces.at(place)).toEqual({ id: 'w5', place });
    expect((await workspaces.on('wsl:ubuntu')).map(w => w.id)).toEqual(['w5']);
  });

  describe('with the workspaces in WSL that Orca lists since host API 1.11', () => {
    const ID = 'identity:wt2:runtime%3Awsl%253Aubuntu:i%201';
    const inWsl = { id: ID, path: '/srv/w', hostId: 'runtime:wsl%3Aubuntu' };
    const worktrees = async (env: string) => (env === 'wsl:ubuntu' ? [{ id: 'r::/srv/w', path: '/srv/w', instanceId: 'i 1' }] : []);
    function orcaWith(rows: typeof inWsl[], from: OrcaCli, skippedHosts?: { hostId: string }[]) {
      const orca = fakeOrca(rows);
      orca.state.skippedHosts = skippedHosts;
      return new Workspaces({ ...orca.api, api: { minor: 11 } }, from);
    }

    it('does not ask the CLI for them again', async () => {
      const environments = vi.fn(cli().environments);
      expect((await orcaWith([inWsl], cli({ environments, worktrees })).on('wsl:ubuntu')).map(w => w.id)).toEqual([ID]);
      expect(environments).not.toHaveBeenCalled();
    });

    it('asks the CLI when Orca left out that distribution, or lists nothing in it', async () => {
      const skipped = [{ hostId: 'runtime:wsl%3Aubuntu' }];
      expect((await orcaWith([inWsl], cli({ worktrees }), skipped).on('wsl:ubuntu')).map(w => w.id)).toEqual([ID, 'r::/srv/w']);
      expect((await orcaWith([], cli({ worktrees })).on('wsl:ubuntu')).map(w => w.id)).toEqual(['r::/srv/w']);
    });

    it('finds the one in view by its id when Orca left it out', async () => {
      const workspaces = orcaWith([], cli({ worktrees }), [{ hostId: 'runtime:wsl%3Aubuntu' }]);
      expect(await workspaces.byId(ID)).toEqual({ id: ID, place: { host: 'wsl:ubuntu', folder: '/srv/w' } });
      expect(await workspaces.byId(`${ID}0`)).toBeNull();
    });
  });

  it('takes a folder of WSL opened by its Windows path for one there', async () => {
    const rows = [{ id: 'unc', path: '\\\\wsl.localhost\\Ubuntu\\srv\\w', hostId: 'local' }, { id: 'c', path: 'C:\\w', hostId: 'local' }];
    const on = (platform: NodeJS.Platform) => new Workspaces(fakeOrca(rows).api, cli(), platform);
    const place = { host: 'wsl:ubuntu', folder: '/srv/w' };
    expect(await on('win32').byId('unc')).toEqual({ id: 'unc', place, byWindowsPath: true });
    expect(await on('win32').at(place)).toMatchObject({ id: 'unc' });
    expect((await on('win32').on('wsl:ubuntu')).map(w => w.id)).toContain('unc');
    expect((await on('win32').on('local')).map(w => w.id)).toEqual(['c']);
    expect(await on('linux').byId('unc')).toMatchObject({ place: { host: 'local', folder: rows[0].path } });
  });

  it('does not wait for the other servers once it is found', async () => {
    const workspaces = listed(cli({
      worktrees: env => (env === 'env 1' ? Promise.resolve([{ id: 'x', path: '/x' }]) : new Promise(() => {})),
    }));
    expect(await workspaces.byId('x')).toMatchObject({ place: { host: 'ssh:t1' } });
  });

  it('is not held up by one server that does not answer', async () => {
    const workspaces = listed(cli({
      environments: async () => [{ id: 'off', name: 'off', host: 'ssh:t9' }, { id: 'env 1', name: 'web', host: 'ssh:t1' }],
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
    // The one Orca names comes first, if it is there.
    const named = join(dir, 'named');
    expect(findOrcaCli({ ...env, ORCA_CLI_COMMAND: named }, 'darwin')).toBe(join(dir, 'bin', 'orca'));
    writeFileSync(named, '');
    expect(findOrcaCli({ ...env, ORCA_CLI_COMMAND: named }, 'darwin')).toBe(named);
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
'environment list --json') echo '{"ok":true,"result":{"environments":[{"id":"e1","name":"web","orcadDeployment":{"sshTargetId":"t1"}},{"id":"e2","name":"pod"},{"id":"wsl:ubuntu","name":"Ubuntu","orcadDeployment":{"kind":"wsl","distro":"Ubuntu"}},{"id":"relayed-wsl:e2:x","name":"x"}]}}' ;;
'worktree list --environment e1 --json') echo '{"ok":true,"result":{"worktrees":[{"id":"r::/a","path":"/a","instanceId":"i1"}]}}' ;;
'worktree activate --environment e1 --worktree id:r::/a --json') echo '{"ok":true,"result":{"worktreeId":"r::/a","activated":true}}' ;;
'worktree activate --environment e1 --worktree id:r::/b --json') echo '{"ok":true,"result":{"worktreeId":"r::/b","activated":true,"hostWindow":"none"}}' ;;
*) echo '{"ok":false,"error":{"message":"not reachable"}}'; exit 1 ;;
esac
`);
    chmodSync(command, 0o755);
    const run = orcaCli(command);
    expect(await run.sshHosts()).toEqual([{ id: 't1', name: 'web' }]);
    expect(await run.environments()).toEqual([
      { id: 'e1', name: 'web', host: 'ssh:t1' }, { id: 'e2', name: 'pod', host: 'runtime:e2' },
      { id: 'wsl:ubuntu', name: 'Ubuntu', host: 'wsl:ubuntu' }, { id: 'relayed-wsl:e2:x', name: 'x', host: 'runtime:relayed-wsl%3Ae2%3Ax' },
    ]);
    expect(await run.worktrees('e1')).toEqual([{ id: 'r::/a', path: '/a', instanceId: 'i1' }]);
    await expect(run.worktrees('e2')).rejects.toThrow('not reachable');
    expect(await run.showWorktree('e1', 'r::/a')).toBe(true);
    expect(await run.showWorktree('e1', 'r::/b')).toBe(false);
    await expect(run.showWorktree('e1', 'r::/c')).rejects.toThrow('not reachable');
    await expect(orcaCli(join(dir, 'none')).sshHosts()).rejects.toThrow(OrcaCliError);
    await expect(orcaCli(null).sshHosts()).rejects.toThrow(OrcaCliError);
  });
});
