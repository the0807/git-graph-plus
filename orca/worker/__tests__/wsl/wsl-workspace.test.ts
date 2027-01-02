import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commit, initRepo } from '../../../../src/git/__tests__/integration/helpers';
import { deactivate, start as startWorker } from '../../main';
import { OrcaCliError, type OrcaCli } from '../../orca-cli';
import type { OrcaWorkspace } from '../../orca-api';
import type { SidebarMessage } from '../../protocol';
import type { ServerConnection } from '../../ssh/connections';
import { ConnectionLostError } from '../../ssh/remote-shell';
import { text } from '../../strings';
import { connectDistro } from '../../wsl/wsl-hosts';
import { toWslUnc } from '../../wsl/wsl-path';
import { fakeOrca } from '../fake-orca';
import { localSh } from '../ssh/test-shell';

// The worker with workspaces in WSL, which a shell on this machine stands for.

const sh = process.platform === 'win32' ? null : localSh();
const noCli = () => Promise.reject(new OrcaCliError('no CLI'));
const NO_CLI: OrcaCli = { sshHosts: noCli, environments: noCli, worktrees: noCli, showWorktree: noCli };
const waitFor = <T>(check: () => T) => vi.waitFor(check, { timeout: 20_000, interval: 50 });

let root: string;
let repo: string;
let gone: Set<string>;
const connectWsl = vi.fn(async (id: string): Promise<ServerConnection> => {
  if (gone.has(id)) throw new ConnectionLostError('', false, false, 'Wsl/Service/WSL_E_DISTRO_NOT_FOUND');
  return connectDistro(id, { command: sh!, args: [], env: process.env });
});

async function start(workspaces: OrcaWorkspace[], platform: NodeJS.Platform = 'win32') {
  const orca = fakeOrca(workspaces, { language: 'en' });
  await startWorker(orca.api, { cli: NO_CLI, connectWsl, platform, aliases: async () => ['web'] });
  const states = (session: string) => orca.messages(session) as unknown as SidebarMessage[];
  return {
    ...orca,
    open: (session: string, panel: string, host: string | undefined, folder = repo) =>
      orca.request(panel, 'gg.open', { session, repo: folder, folder, host, language: 'en', theme: 'dark' }),
    openSidebar: (session: string, workspaceId: string) => orca.request('side', 'gg.sidebar.open', { session, workspaceId, language: 'en' }),
    ofType: (session: string, type: string) => orca.messages(session).filter(m => m.type === type),
    stateOf: (session: string) => states(session).filter(m => m.type === 'sidebar.state').at(-1),
    branches: (session: string) => states(session).flatMap(m => (m.type === 'sidebar.rows' && m.view === 'branches' ? [m.rows.map(r => r.id)] : [])).at(-1),
  };
}

beforeEach(() => {
  connectWsl.mockClear();
  gone = new Set();
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ggp-wsl-')));
  repo = join(root, 'repo');
  initRepo(repo);
  commit(repo, 'one');
});
afterEach(async () => {
  deactivate();
  await vi.waitFor(() => rmSync(root, { recursive: true, force: true }), { timeout: 10_000, interval: 200 });
});

describe.skipIf(!sh)('a WSL workspace', () => {
  const inUbuntu = () => ({ id: 'w1', path: repo, hostId: 'runtime:wsl%3Aubuntu' });
  const inDebian = () => ({ id: 'w2', path: repo, hostId: 'runtime:wsl%3Adebian' });

  it('opens in the graph and the sidebar with nothing to choose', async () => {
    const orca = await start([inUbuntu()]);
    await orca.commands.get('open')!();
    expect(orca.calls.at(-1)).toEqual(['editor.open', { workspaceId: 'w1', path: '.git/git-graph-plus/repo.gitgraphplus' }]);
    expect(JSON.parse(readFileSync(join(repo, '.git/git-graph-plus/repo.gitgraphplus'), 'utf8'))).toMatchObject({ repo, folder: repo, host: 'wsl:ubuntu' });
    await orca.open('s1', 'p1', 'wsl:ubuntu');
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.ofType('s1', 'logData')).toHaveLength(1));
    await orca.openSidebar('side', 'w1');
    await waitFor(() => expect(orca.branches('side')).toEqual(['branch:main']));
    expect(orca.stateOf('side')).toMatchObject({ repo });
    expect(orca.stateOf('side')).not.toHaveProperty('server');
    expect(connectWsl).toHaveBeenCalledExactlyOnceWith('wsl:ubuntu');
  });

  it('says why it can not be opened, without a server to choose', async () => {
    gone.add('wsl:ubuntu');
    const orca = await start([inUbuntu()]);
    await orca.openSidebar('side', 'w1');
    const message = text('distroNotFound', 'en', 'ubuntu');
    await waitFor(() => expect(orca.stateOf('side')).toMatchObject({ repo: null, message }));
    expect(orca.stateOf('side')).not.toHaveProperty('server');
    await expect(orca.request('side', 'gg.sidebar.server', { session: 'side', choice: 'web' })).rejects.toThrow();
    await expect(orca.open('s1', 'p1', 'wsl:ubuntu')).rejects.toThrow(message);
    gone.clear();
    await orca.openSidebar('again', 'w1');
    await waitFor(() => expect(orca.branches('again')).toEqual(['branch:main']));
  });

  it('names a folder that is not in the distribution', async () => {
    const path = join(root, 'missing');
    const orca = await start([{ ...inUbuntu(), path }]);
    await orca.openSidebar('side', 'w1');
    await waitFor(() => expect(orca.stateOf('side')).toMatchObject({ message: text('folderNotInDistro', 'en', path) }));
  });

  it('is kept apart from one at the same path in another distribution', async () => {
    const orca = await start([inUbuntu(), inDebian()]);
    await orca.open('ubuntu', 'p1', 'wsl:ubuntu');
    await orca.open('debian', 'p2', 'wsl:debian');
    for (const [panel, session] of [['p1', 'ubuntu'], ['p2', 'debian']]) await orca.send(panel, session, { type: 'getBranches' });
    await waitFor(() => { for (const session of ['ubuntu', 'debian']) expect(orca.ofType(session, 'branchData')).not.toHaveLength(0); });
    for (const [workspace, session, other] of [['w1', 'ubuntu', 'debian'], ['w2', 'debian', 'ubuntu']]) {
      const side = `side-${workspace}`;
      await orca.openSidebar(side, workspace);
      await waitFor(() => expect(orca.branches(side)).toEqual(['branch:main']));
      const before = orca.ofType(other, 'showModal').length;
      await orca.request('side', 'gg.sidebar.run', { session: side, view: 'branches', id: null, command: 'gitGraphPlus.createBranch' });
      await waitFor(() => expect(orca.ofType(session, 'showModal')).toHaveLength(1));
      expect(orca.ofType(other, 'showModal')).toHaveLength(before);
    }
    expect(connectWsl.mock.calls.map(([id]) => id)).toEqual(['wsl:ubuntu', 'wsl:debian']);
  });

  it('opens in the workspace in view when Orca has the folder twice', async () => {
    const orca = await start([{ id: 'unc', path: toWslUnc('ubuntu', repo), hostId: 'local' }, inUbuntu()]);
    const opened = () => orca.calls.filter(([method]) => method === 'editor.open').map(([, params]) => (params as { workspaceId: string }).workspaceId);
    writeFileSync(join(repo, 'a.ts'), '');
    await orca.open('s1', 'p1', 'wsl:ubuntu');
    for (const id of ['w1', 'unc']) {
      orca.state.focused = id;
      await orca.send('p1', 's1', { type: 'openFile', payload: { file: 'a.ts' } });
      await waitFor(() => expect(opened().at(-1)).toBe(id));
    }
    orca.close('p1');
    for (const id of ['w1', 'unc']) {
      orca.state.focused = id;
      const before = opened().length;
      await orca.openSidebar(`side-${id}`, id);
      await waitFor(() => expect(orca.branches(`side-${id}`)).toEqual(['branch:main']));
      await orca.request('side', 'gg.sidebar.run', { session: `side-${id}`, view: 'branches', id: null, command: 'gitGraphPlus.createBranch' });
      await waitFor(() => expect(opened().slice(before)).toEqual([id]));
    }
  }, 60_000);

  it.each([['its Windows path', true], ['WSL', false]])('opens a file whose name Windows can not hold, in one opened by %s', async (_by, windows) => {
    writeFileSync(join(repo, 'log-12:30.txt'), '');
    const orca = await start([windows ? { id: 'w1', path: toWslUnc('ubuntu', repo), hostId: 'local' } : inUbuntu()]);
    await orca.open('s1', 'p1', 'wsl:ubuntu');
    await orca.send('p1', 's1', { type: 'openFile', payload: { file: 'log-12:30.txt' } });
    await waitFor(() => expect(orca.calls).toContainEqual(['editor.open', { workspaceId: 'w1', path: windows ? 'log-12\uF03A30.txt' : 'log-12:30.txt' }]));
  });

  it('opens a folder whose name Windows can not hold', async () => {
    const odd = join(root, 'a:b');
    initRepo(odd);
    commit(odd, 'one');
    const orca = await start([{ id: 'w1', path: toWslUnc('ubuntu', odd), hostId: 'local' }]);
    await orca.commands.get('open')!();
    expect(orca.calls.at(-1)).toEqual(['editor.open', { workspaceId: 'w1', path: '.git/git-graph-plus/a\uF03Ab.gitgraphplus' }]);
  });

  it('works while another distribution does not', async () => {
    gone.add('wsl:debian');
    const orca = await start([inUbuntu(), inDebian()]);
    await orca.openSidebar('bad', 'w2');
    await waitFor(() => expect(orca.stateOf('bad')).toMatchObject({ repo: null, message: text('distroNotFound', 'en', 'debian') }));
    await orca.openSidebar('good', 'w1');
    await waitFor(() => expect(orca.branches('good')).toEqual(['branch:main']));
  });

  it('opens by a view file from before, with the Windows path', async () => {
    const unc = toWslUnc('Ubuntu', repo);
    const orca = await start([{ id: 'w1', path: unc, hostId: 'local' }]);
    await orca.open('s1', 'p1', undefined, unc);
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.ofType('s1', 'logData')).toHaveLength(1));
    expect(connectWsl).toHaveBeenCalledExactlyOnceWith('wsl:ubuntu');

    // The tab was open when the plugin was updated: it goes on where it was.
    await orca.request('p1', 'gg.open', {
      session: 's2', repo: unc, folder: unc, language: 'en', theme: 'dark', resume: { repo: unc, getLog: { type: 'getLog', payload: {} } },
    });
    await waitFor(() => expect(orca.ofType('s2', 'fullRefresh')).not.toHaveLength(0));
    expect(orca.ofType('s2', 'repoChanged').map(m => m.payload)).not.toContainEqual({ what: 'repo' });
  });
});
