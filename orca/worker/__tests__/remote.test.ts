import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commit, initRepo, runGit } from '../../../src/git/__tests__/integration/helpers';
import { deactivate, start as startWorker } from '../main';
import { OrcaCliError, type OrcaCli } from '../orca-cli';
import type { SidebarMessage } from '../protocol';
import { ConnectionLostError } from '../ssh/remote-shell';
import type { ServerConnection } from '../ssh/connections';
import { ShellPool, sshArgs } from '../ssh/shell-pool';
import { connectShellHost } from '../ssh/shell-repo-host';
import { text } from '../strings';
import { fakeOrca } from './fake-orca';
import { localSh, SSH_CONFIG, SSH_SERVERS } from './ssh/test-shell';

// The worker with workspaces on a server, which a shell on this machine
// stands for. Its paths are POSIX ones, which Windows' aren't.

const sh = process.platform === 'win32' ? null : localSh();
const CHOSEN = { sshServers: { 'ssh:t1': 'web' }, language: 'en' };
const noCli = () => Promise.reject(new OrcaCliError('no CLI'));
const NO_CLI: OrcaCli = { sshHosts: noCli, environments: noCli, worktrees: noCli, showWorktree: noCli };
const waitFor = <T>(check: () => T) => vi.waitFor(check, { timeout: 20_000, interval: 50 });

let root: string;
let repo: string;
let failure: Error | null;
const overSh = async (id: string): Promise<ServerConnection> => {
  if (failure) throw failure;
  const pool = new ShellPool(sh!, []);
  return { host: await connectShellHost(id, pool), dispose: () => pool.dispose() };
};
const connect = vi.fn((id: string, _alias: string) => overSh(id));

async function start({ stored = CHOSEN as Record<string, never> | typeof CHOSEN | null, hostId = 'ssh:t1', cli = NO_CLI, listed = true, path = repo } = {}) {
  const orca = fakeOrca(listed ? [{ id: 'w1', path, hostId }] : [], stored);
  orca.state.focused = 'w1';
  await startWorker(orca.api, { connect, cli, aliases: async () => ['web', 'db'] });
  const open = (session = 's1', panel = 'p1', host: string | undefined = 'ssh:t1', folder = path) =>
    orca.request(panel, 'gg.open', { session, repo: folder, folder, host, language: 'en', theme: 'dark' });
  const ofType = (session: string, type: string) => orca.messages(session).filter(m => m.type === type);
  const openSidebar = (session = 'side', workspaceId = 'w1') => orca.request('side', 'gg.sidebar.open', { session, workspaceId, language: 'en' });
  const stateOf = (session = 'side') => (orca.messages(session) as unknown as SidebarMessage[]).filter(m => m.type === 'sidebar.state').at(-1);
  const branches = (session = 'side') => (orca.messages(session) as unknown as SidebarMessage[])
    .flatMap(m => (m.type === 'sidebar.rows' && m.view === 'branches' ? [m.rows.map(r => r.id)] : [])).at(-1);
  const opened = () => orca.calls.filter(([method]) => /open$/.test(method));
  return { ...orca, open, ofType, openSidebar, stateOf, branches, opened };
}

beforeEach(() => {
  connect.mockClear();
  failure = null;
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ggp-remote-')));
  repo = join(root, "it's a repo");
  initRepo(repo);
  commit(repo, 'one');
});
afterEach(async () => {
  deactivate();
  await vi.waitFor(() => rmSync(root, { recursive: true, force: true }), { timeout: 10_000, interval: 200 });
});

describe.skipIf(!sh)('an SSH workspace', () => {
  it('opens in the graph, by a view file on the server', async () => {
    const orca = await start();
    await orca.commands.get('open')!();
    const path = ".git/git-graph-plus/it's a repo.gitgraphplus";
    expect(orca.opened()).toEqual([['editor.open', { workspaceId: 'w1', path }]]);
    expect(JSON.parse(readFileSync(join(repo, path), 'utf8'))).toEqual({ version: 1, repo, folder: repo, host: 'ssh:t1' });

    await orca.open();
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.ofType('s1', 'logData')).toHaveLength(1));
    expect(orca.ofType('s1', 'logData')[0].payload).toMatchObject({ commits: [{ subject: 'one' }] });
    expect(connect).toHaveBeenCalledExactlyOnceWith('ssh:t1', 'web', expect.any(AbortSignal));
    expect(orca.ofType('s1', 'error')).toEqual([]);
  });

  it('keeps its view file out of the status, where that has to be in the folder', async () => {
    const worktree = join(root, 'wt');
    runGit(repo, ['worktree', 'add', '-q', worktree]);
    const exclude = join(repo, '.git', 'info', 'exclude');
    writeFileSync(exclude, Buffer.from([0xe9]));
    const orca = await start({ path: worktree });
    await orca.commands.get('open')!();
    expect(orca.opened()).toEqual([['editor.open', { workspaceId: 'w1', path: '.git-graph-plus/wt.gitgraphplus' }]]);
    expect(readFileSync(exclude, 'latin1')).toBe('\xe9\n.git-graph-plus/\n');
    expect(runGit(worktree, ['status', '--porcelain'])).toBe('');
  });

  it('opens from a view file that another computer wrote, which has its own id for the server', async () => {
    const orca = await start({ cli: { ...NO_CLI, environments: async () => [] } });
    await orca.open('s1', 'p1', 'ssh:of-the-other');
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.ofType('s1', 'logData')).toHaveLength(1));
    expect(connect.mock.calls.map(([id]) => id)).toEqual(['ssh:t1']);
    // Only what is in view, which the file is in.
    await expect(orca.open('s2', 'p2', 'ssh:of-the-other', root)).rejects.toThrow(text('unknownRepository', 'en'));
    orca.state.focused = undefined;
    await expect(orca.open('s2', 'p2', 'ssh:of-the-other')).rejects.toThrow(text('unknownRepository', 'en'));
  });

  it('opens from a view file that Orca on the server wrote, for which the folder is a local one', async () => {
    const orca = await start();
    await orca.request('p1', 'gg.open', { session: 's1', repo, folder: repo, language: 'en', theme: 'dark' });
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.ofType('s1', 'logData')).toHaveLength(1));
    expect(connect.mock.calls.map(([id]) => id)).toEqual(['ssh:t1']);
  });

  it('refuses a linked view file', async () => {
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, join(repo, '.git', 'git-graph-plus'));
    const orca = await start();
    await expect((async () => orca.commands.get('open')!())()).rejects.toThrow(text('viewFileIsLink', 'en'));
    expect(existsSync(join(elsewhere, "it's a repo.gitgraphplus"))).toBe(false);
  });

  it('is not opened out of view by a view file that names another host', async () => {
    const orca = await start({ stored: { ...CHOSEN, sshServers: { 'ssh:t1': 'web', 'ssh:t2': 'db' } } as never });
    orca.state.focused = undefined;
    for (const host of ['ssh:t2', undefined]) await expect(orca.request('p1', 'gg.open', { session: 's1', repo, folder: repo, host, language: 'en', theme: 'dark' })).rejects.toThrow();
    expect(connect).not.toHaveBeenCalled();
  });

  it('has to have its server chosen first, which the sidebar asks for', async () => {
    const orca = await start({ stored: {} });
    await expect(orca.open()).rejects.toThrow(text('serverNotChosen', 'en'));
    await orca.openSidebar();
    await waitFor(() => expect(orca.stateOf()).toMatchObject({ repo: null, server: { aliases: ['web', 'db'], suggested: null, chosen: null } }));
    expect(connect).not.toHaveBeenCalled();

    expect(await orca.request('side', 'gg.sidebar.server', { session: 'side', choice: 'web' })).toBeNull();
    await orca.openSidebar('again');
    await waitFor(() => expect(orca.branches('again')).toEqual(['branch:main']));
    expect(orca.stateOf('again')).toMatchObject({ repo, server: { chosen: 'web' } });
    await orca.open();
  });

  it('uses the chosen server also when Orca can neither read nor save what is kept', async () => {
    const orca = await start({ stored: null });
    await orca.openSidebar();
    expect(orca.eventsOf('gg.notify', 'side').map(n => n.message)).toEqual([text('storageUnreadable', 'en')]);
    expect(await orca.request('side', 'gg.sidebar.server', { session: 'side', choice: 'web' })).toBeNull();
    await orca.openSidebar('again');
    await waitFor(() => expect(orca.branches('again')).toEqual(['branch:main']));
    expect(orca.eventsOf('gg.notify')).toHaveLength(1);
  });

  it('says why the server can not be used, with what to do about it', async () => {
    failure = new ConnectionLostError('Host key verification failed.', false);
    const orca = await start({ stored: {} });
    await orca.openSidebar();
    const problem = { message: text('hostKeyUnknown', 'en'), detail: 'Host key verification failed.', command: 'ssh web' };
    expect(await orca.request('side', 'gg.sidebar.server', { session: 'side', choice: 'web' })).toEqual(problem);
    deactivate();

    const later = await start();
    await later.openSidebar();
    await waitFor(() => expect(later.stateOf()).toMatchObject({ repo: null, server: { chosen: 'web', problem } }));
    await expect(later.open()).rejects.toThrow(`${problem.message} ssh web Host key verification failed.`);
    failure = null;
    await later.openSidebar('again');
    await waitFor(() => expect(later.branches('again')).toEqual(['branch:main']));
  });

  it('lets another server be chosen when the folder is not on this one', async () => {
    const path = join(root, 'gone');
    const orca = await start({ path });
    await orca.openSidebar();
    await waitFor(() => expect(orca.stateOf()).toMatchObject({
      repo: null, server: { chosen: 'web', aliases: ['web', 'db'], problem: { message: text('folderNotOnServer', 'en', path) } },
    }));
  });

  it('names the server when its folder has no repository, as it may be the wrong one', async () => {
    const path = join(root, 'empty');
    mkdirSync(path);
    const orca = await start({ path });
    await orca.openSidebar();
    await waitFor(() => expect(orca.stateOf()).toMatchObject({ repo: null, message: text('notARepository', 'en'), server: { chosen: 'web' } }));
  });

  it('explains a connection lost after it was made', async () => {
    const orca = await start();
    await orca.openSidebar();
    const lost = () => Promise.reject(new ConnectionLostError('Connection reset by peer', false));
    // What the next command on it runs into.
    const { host } = await connect.mock.results[0].value as ServerConnection;
    vi.spyOn(host, 'exists').mockImplementation(lost);
    await orca.openSidebar('again');
    const problem = { message: text('unreachable', 'en'), detail: 'Connection reset by peer' };
    await waitFor(() => expect(orca.stateOf('again')).toMatchObject({ repo: null, server: { chosen: 'web', problem } }));
    const line = `${problem.message} ${problem.detail}`;
    await expect((async () => orca.commands.get('open')!())()).rejects.toThrow(line);
  });

  it('ends the tabs of a server that is chosen again', async () => {
    const orca = await start();
    await orca.openSidebar();
    await orca.open();
    expect(await orca.request('side', 'gg.sidebar.server', { session: 'side', choice: null })).toBeNull();
    expect(await orca.request('p1', 'gg.ping', { session: 's1' })).toEqual({ status: 'unknown' });
    await expect(orca.open('s2')).rejects.toThrow(text('serverNotChosen', 'en'));
  });

  it('is kept apart from a local one with the same path', async () => {
    const orca = await start();
    orca.state.workspaces.push({ id: 'w2', path: repo, hostId: 'local' });
    await orca.open('far', 'p1');
    await orca.request('p2', 'gg.open', { session: 'near', repo, folder: repo, language: 'en', theme: 'dark' });
    for (const [panel, session] of [['p1', 'far'], ['p2', 'near']]) await orca.send(panel, session, { type: 'getBranches' });
    await waitFor(() => { for (const session of ['far', 'near']) expect(orca.ofType(session, 'branchData')).not.toHaveLength(0); });

    for (const [workspace, session, other] of [['w1', 'far', 'near'], ['w2', 'near', 'far']]) {
      await orca.openSidebar(`side-${workspace}`, workspace);
      await waitFor(() => expect(orca.branches(`side-${workspace}`)).toEqual(['branch:main']));
      const before = orca.ofType(other, 'showModal').length;
      await orca.request('side', 'gg.sidebar.run', { session: `side-${workspace}`, view: 'branches', id: null, command: 'gitGraphPlus.createBranch' });
      await waitFor(() => expect(orca.ofType(session, 'showModal')).toHaveLength(1));
      expect(orca.ofType(other, 'showModal')).toHaveLength(before);
      await waitFor(() => expect(orca.opened().at(-1)).toMatchObject(['editor.open', { workspaceId: workspace }]));
    }

    // Folded open in one only.
    await orca.request('side', 'gg.sidebar.toggle', { session: 'side-w2', view: 'tags', id: null, open: true });
    await orca.openSidebar('far-again', 'w1');
    await waitFor(() => expect(orca.stateOf('far-again')?.collapsed).toContain('tags'));
    await orca.openSidebar('near-again', 'w2');
    await waitFor(() => expect(orca.stateOf('near-again')?.collapsed).not.toContain('tags'));
  });

  it('opens its files and worktrees there, and copies a path instead of showing it here', async () => {
    writeFileSync(join(repo, 'a b.ts'), '');
    const orca = await start();
    // The same folder here must not be taken for it.
    orca.state.workspaces.unshift({ id: 'here', path: repo, hostId: 'local' });
    await orca.open();
    await orca.send('p1', 's1', { type: 'openFile', payload: { file: 'a b.ts' } });
    await waitFor(() => expect(orca.opened()).toEqual([['editor.open', { workspaceId: 'w1', path: 'a b.ts' }]]));
    await orca.send('p1', 's1', { type: 'openWorktreeInNewWindow', payload: { path: repo } });
    await waitFor(() => expect(orca.opened()).toContainEqual(['workspace.open', { workspaceId: 'w1' }]));
    await orca.send('p1', 's1', { type: 'revealInExplorer', payload: { file: 'a b.ts' } });
    await waitFor(() => expect(JSON.stringify(orca.ofType('s1', 'gg.task'))).toContain(JSON.stringify(text('revealOnServer', 'en', join(repo, 'a b.ts'))).slice(1, -1)));
  });

  it('shows what changes there while in view, and what changed meanwhile once it is again', async () => {
    const orca = await start();
    await orca.openSidebar();
    await orca.open();
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.branches()).toEqual(['branch:main']));
    await waitFor(() => expect(orca.ofType('s1', 'logData')).not.toHaveLength(0));
    // The first look, which the next is compared with.
    await new Promise(resolve => { setTimeout(resolve, 1_500); });
    runGit(repo, ['branch', 'one']);
    await waitFor(() => expect(orca.branches()).toEqual(['branch:main', 'branch:one']));
    await waitFor(() => expect(orca.ofType('s1', 'repoChanged').at(-1)?.payload).toEqual({ what: 'refs' }));

    const show = async (visible: boolean) => {
      for (const [panel, session] of [['side', 'side'], ['p1', 's1']]) await orca.request(panel, 'gg.visible', { session, visible });
    };
    await show(false);
    const before = orca.ofType('s1', 'repoChanged').length;
    runGit(repo, ['branch', 'two']);
    await new Promise(resolve => { setTimeout(resolve, 6_500); });
    expect(orca.ofType('s1', 'repoChanged')).toHaveLength(before);
    await show(true);
    await waitFor(() => expect(orca.ofType('s1', 'repoChanged').length).toBeGreaterThan(before));
    await waitFor(() => expect(orca.branches()).toEqual(['branch:main', 'branch:one', 'branch:two']));
  }, 40_000);

  it('shows changes in the sidebar while the graph is open but out of view', async () => {
    const orca = await start();
    await orca.openSidebar();
    await orca.open();
    await waitFor(() => expect(orca.branches()).toEqual(['branch:main']));
    await orca.request('p1', 'gg.visible', { session: 's1', visible: false });
    await new Promise(resolve => { setTimeout(resolve, 1_500); });
    runGit(repo, ['branch', 'one']);
    await waitFor(() => expect(orca.branches()).toEqual(['branch:main', 'branch:one']));
  }, 40_000);

  it('is found by the CLI when Orca does not list it', async () => {
    const cli: OrcaCli = {
      ...NO_CLI,
      sshHosts: async () => [{ id: 't1', name: 'db' }],
      environments: async () => [{ id: 'e1', name: 'db', host: 'ssh:t1' }],
      worktrees: async () => [{ id: 'w1', path: repo }],
    };
    const orca = await start({ listed: false, cli, stored: {} });
    await orca.openSidebar();
    await waitFor(() => expect(orca.stateOf()).toMatchObject({ server: { suggested: 'db' } }));
    await orca.request('side', 'gg.sidebar.server', { session: 'side', choice: 'db' });
    await orca.commands.get('open')!();
    expect(orca.opened()).toMatchObject([['editor.open', { workspaceId: 'w1' }]]);
    await orca.open();
  });

  it('is named to the panel by what Orca tells the worker', async () => {
    const orca = await start();
    expect(await orca.request('side', 'gg.sidebar.workspace', null)).toBe('w1');
    orca.state.focused = undefined;
    expect(await orca.request('side', 'gg.sidebar.workspace', null)).toBeNull();
  });

  it('says so when it can not be told where a workspace is', async () => {
    const orca = await start({ listed: false });
    await orca.openSidebar();
    await waitFor(() => expect(orca.stateOf()).toMatchObject({ repo: null, message: `${text('workspaceNotFound', 'en')} no CLI` }));
    await expect((async () => orca.commands.get('open')!())()).rejects.toThrow(text('workspaceNotFound', 'en'));
  });
});

describe.skipIf(!sh)('a workspace on a paired server', () => {
  const PAIRED: OrcaCli = {
    sshHosts: noCli,
    environments: async () => [{ id: 'mac', name: 'Studio', host: 'runtime:mac' }],
    worktrees: async () => [{ id: 'w1', path: repo }],
    showWorktree: noCli,
  };
  /** With the worker's own way to connect. */
  const startPaired = async () => {
    const orca = fakeOrca([], { language: 'en' });
    orca.state.focused = 'w1';
    await startWorker(orca.api, { cli: PAIRED });
    const openSidebar = (session: string) => orca.request('side', 'gg.sidebar.open', { session, workspaceId: 'w1', language: 'en' });
    const states = (session: string) => (orca.messages(session) as unknown as SidebarMessage[]).filter(m => m.type === 'sidebar.state');
    return { ...orca, openSidebar, stateOf: (session: string) => states(session).at(-1) };
  };

  it('opens in the graph and the sidebar through the command the user gives', async () => {
    const orca = await startPaired();
    await expect((async () => orca.commands.get('open')!())()).rejects.toThrow(text('serverNotChosen', 'en'));
    await orca.openSidebar('first');
    await waitFor(() => expect(orca.stateOf('first')).toMatchObject({ repo: null, server: { kind: 'paired', command: null } }));

    // A line for the shell, also Windows': quotes, and more than one command.
    const choice = `echo hello there&& "${sh}"`;
    expect(await orca.request('side', 'gg.sidebar.server', { session: 'first', choice })).toBeNull();
    await orca.openSidebar('again');
    await waitFor(() => expect(orca.stateOf('again')).toMatchObject({ repo, server: { kind: 'paired', command: choice, name: 'Studio' } }));

    await orca.commands.get('open')!();
    expect(orca.calls.filter(([method]) => method === 'editor.open')).toMatchObject([['editor.open', { workspaceId: 'w1' }]]);
    await orca.request('p1', 'gg.open', { session: 's1', repo, folder: repo, host: 'runtime:mac', language: 'en', theme: 'dark' });
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.messages('s1').filter(m => m.type === 'logData')).toHaveLength(1));
  });

  it('shows what a command that does not work says, and does not keep it', async () => {
    const orca = await startPaired();
    await orca.openSidebar('first');
    const server = (choice: string) => orca.request('side', 'gg.sidebar.server', { session: 'first', choice });
    expect(await server('echo no such container >&2; exit 1')).toEqual({ message: text('serverFailed', 'en'), detail: 'no such container' });
    const asked = 'echo Host key verification failed. >&2; exit 255';
    expect(await server(asked)).toEqual({ message: text('hostKeyUnknown', 'en'), detail: 'Host key verification failed.', command: asked });
    await expect((async () => orca.commands.get('open')!())()).rejects.toThrow(text('serverNotChosen', 'en'));
  });
});

// Nothing of these is on this machine, so what is read here instead fails.
describe.each(SSH_SERVERS)('a workspace on %s', alias => {
  it('opens in the graph and the sidebar', async () => {
    connect.mockImplementationOnce(async (id: string) => {
      const pool = new ShellPool('ssh', ['-F', SSH_CONFIG!, ...sshArgs(alias)]);
      return { host: await connectShellHost(id, pool), dispose: () => pool.dispose() };
    });
    const orca = await start({ path: '/srv/repos/demo' });
    await orca.commands.get('open')!();
    await orca.open();
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await orca.openSidebar();
    await waitFor(() => {
      expect(orca.ofType('s1', 'logData')).toHaveLength(1);
      expect(orca.branches()).toContain('branch:main');
    });
    await waitFor(() => expect(orca.ofType('s1', 'repoList').at(-1)?.payload).toMatchObject({ active: '/srv/repos/demo' }));
    expect(orca.ofType('s1', 'error')).toEqual([]);
  });
});
