import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { commit, initRepo, runGit } from '../../../src/git/__tests__/integration/helpers';
import { GitService } from '../../../src/git/git-service';
import activate, { deactivate } from '../main';
import type { SidebarMessage, SidebarView } from '../protocol';
import { text } from '../strings';
import { fakeOrca } from './fake-orca';
import { makeTempDir } from '../../__tests__/temp-dir';

// The sidebar panel's half of the worker, with the real views, commands and git.

let root: string;
let repo: string;
beforeEach(() => {
  root = makeTempDir('ggp-orca-side-');
  repo = join(root, 'repo');
  initRepo(repo);
  commit(repo, 'one');
});
afterEach(async () => {
  vi.restoreAllMocks();
  deactivate();
  await vi.waitFor(() => rmSync(root, { recursive: true, force: true }), { timeout: 10_000, interval: 200 });
});

const waitFor = <T>(check: () => T) => vi.waitFor(check, { timeout: 20_000, interval: 50 });

async function start(stored = {}, settings = {}) {
  const orca = fakeOrca([{ id: 'w1', path: repo, hostId: 'local' }], stored, settings);
  await activate(orca.api);
  const openSidebar = (session = 'side', workspaceId: string | null = 'w1') => orca.request('side', 'gg.sidebar.open', { session, workspaceId, language: 'ko' });
  const openGraph = (session: string, folder: string, panel = 'graph') => orca.request(panel, 'gg.open', { session, repo: folder, folder, language: 'ko', theme: 'dark' });
  const messages = (session = 'side') => orca.messages(session) as unknown as SidebarMessage[];
  const stateOf = (session = 'side') => messages(session).filter(m => m.type === 'sidebar.state').at(-1);
  const rows = (view: SidebarView, session = 'side') => messages(session).flatMap(m => (m.type === 'sidebar.rows' && m.view === view ? [m.rows] : [])).at(-1);
  const ids = (view: SidebarView, session = 'side') => rows(view, session)?.map(r => r.id);
  const toggle = (view: SidebarView, open: boolean, id: string | null = null) => orca.request('side', 'gg.sidebar.toggle', { session: 'side', view, id, open });
  const run = (command: string, view: SidebarView, id: string | null = null) => orca.request('side', 'gg.sidebar.run', { session: 'side', view, id, command: `gitGraphPlus.${command}` });
  const modals = (session: string) => orca.messages(session).filter(m => m.type === 'showModal').map(m => m.payload);
  const notices = () => orca.eventsOf('gg.notify', 'side').map(n => n.message);
  const tasks = () => orca.messages('side').filter(m => m.type === 'gg.task') as unknown as Array<{ id: number; task: Record<string, unknown> }>;
  /** A graph tab ready for modals. */
  const graphReady = async (session: string, folder: string) => {
    await openGraph(session, folder);
    await orca.send('graph', session, { type: 'getBranches' });
    await waitFor(() => expect(orca.messages(session).some(m => m.type === 'branchData')).toBe(true));
  };
  return { ...orca, openSidebar, openGraph, graphReady, stateOf, rows, ids, toggle, run, modals, notices, tasks };
}

const stash = (name: string) => {
  writeFileSync(join(repo, 'file.txt'), name);
  runGit(repo, ['stash', 'push', '-u', '-m', name]);
};

describe('the sidebar panel', () => {
  it('lists the five views, reading a closed one only once it is opened', async () => {
    runGit(repo, ['branch', 'feat/x']);
    runGit(repo, ['tag', 'v1']);
    runGit(repo, ['remote', 'add', 'origin', 'https://example.com/a.git']);
    stash('wip');
    const orca = await start();
    const tags = vi.spyOn(GitService.prototype, 'tags');
    await orca.openSidebar();
    await waitFor(() => expect(orca.ids('branches')).toEqual(['branch:main', 'branches/feat']));
    expect(orca.stateOf()).toMatchObject({ repo, collapsed: ['remotes', 'tags', 'stashes', 'worktrees'] });
    expect(tags).not.toHaveBeenCalled();
    for (const view of ['remotes', 'tags', 'stashes', 'worktrees'] as const) await orca.toggle(view, true);
    await waitFor(() => {
      expect(orca.ids('remotes')).toEqual(['remote:origin']);
      expect(orca.ids('tags')).toEqual(['tag:v1']);
      expect(orca.rows('stashes')).toMatchObject([{ label: 'stash@{0}', context: 'stash', icon: 'archive' }]);
      expect(orca.rows('worktrees')).toMatchObject([{ context: 'worktree-main' }]);
    });
    expect(orca.violations).toEqual([]);
  });

  it('keeps what is open for the next time, per repository', async () => {
    runGit(repo, ['branch', 'feat/x']);
    const orca = await start();
    await orca.openSidebar();
    await waitFor(() => expect(orca.ids('branches')).toHaveLength(2));
    await orca.toggle('branches', true, 'branches/feat');
    await orca.toggle('tags', true);
    await waitFor(() => expect(orca.ids('branches')).toContain('branch:feat/x'));
    deactivate();
    const again = await start(Object.fromEntries(orca.storage));
    await again.openSidebar();
    await waitFor(() => expect(again.ids('branches')).toContain('branch:feat/x'));
    expect(again.stateOf()).toMatchObject({ collapsed: ['remotes', 'stashes', 'worktrees'] });
  });

  it('tells whether the current branch has an upstream', async () => {
    const orca = await start();
    await orca.openSidebar();
    await waitFor(() => expect(orca.stateOf()).toMatchObject({ hasUpstream: false }));
  });

  it('tells the animations setting, also when it changes', async () => {
    const orca = await start();
    await orca.openSidebar();
    await waitFor(() => expect(orca.stateOf()).toMatchObject({ animations: true }));
    await orca.changeSetting('animations', false);
    await waitFor(() => expect(orca.stateOf()).toMatchObject({ animations: false }));
  });

  it('refreshes when a ref changes on disk, with automatic refresh on', async () => {
    const orca = await start();
    await orca.openSidebar();
    await waitFor(() => expect(orca.ids('branches')).toEqual(['branch:main']));
    let n = 0;
    await vi.waitFor(() => {
      runGit(repo, ['branch', `outside${++n}`]);
      expect(orca.ids('branches')).toContain('branch:outside1');
    }, { timeout: 25_000, interval: 2_500 });
  });

  it('explains why it shows no repository', async () => {
    const orca = await start();
    const empty = join(root, 'empty');
    mkdirSync(empty);
    orca.state.workspaces.push({ id: 'w2', path: empty, hostId: 'local' }, { id: 'w3', path: repo, hostId: 'other:x' });
    for (const [id, key] of [[null, 'noWorkspace'], ['w2', 'notARepository'], ['w3', 'workspaceNotSupported']] as const) {
      await orca.openSidebar(`side-${id}`, id);
      await waitFor(() => expect(orca.stateOf(`side-${id}`)).toMatchObject({ repo: null, message: text(key, 'ko') }));
    }
    // The panel has one session: the last.
    expect(await orca.request('side', 'gg.ping', { session: 'side-null' })).toEqual({ status: 'unknown' });
    expect(await orca.request('side', 'gg.ping', { session: 'side-w3' })).toMatchObject({ status: 'alive' });
  });

  it('shows the workspace asked for last, however long each takes to open', async () => {
    const other = join(root, 'other');
    initRepo(other);
    const orca = await start();
    orca.state.workspaces.push({ id: 'w2', path: other, hostId: 'local' });
    const [first, second] = await Promise.allSettled([orca.openSidebar('a', 'w1'), orca.openSidebar('b', 'w2')]);
    expect(first.status).toBe('rejected');
    expect(second.status).toBe('fulfilled');
    expect(orca.stateOf('b')).toMatchObject({ repo: other });
  });
});

describe('beside a graph tab', () => {
  it('follows the repository chosen there, and no other folder\'s tab', async () => {
    const inner = join(repo, 'inner');
    initRepo(inner);
    commit(inner, 'inner one');
    runGit(inner, ['branch', 'only-inner']);
    const orca = await start();
    orca.state.workspaces.push({ id: 'w2', path: root, hostId: 'local' });
    await orca.openSidebar();
    await orca.openGraph('g', repo);
    await waitFor(() => expect(JSON.stringify(orca.messages('g').filter(m => m.type === 'repoList'))).toContain('inner'));
    await orca.send('graph', 'g', { type: 'switchRepo', payload: { path: inner } });
    await waitFor(() => expect(orca.stateOf()).toMatchObject({ repo: inner }));
    await waitFor(() => expect(orca.ids('branches')).toContain('branch:only-inner'));

    await orca.request('graph2', 'gg.open', { session: 'g2', repo, folder: root, language: 'ko', theme: 'dark' });
    await waitFor(() => expect(JSON.stringify(orca.messages('g2').filter(m => m.type === 'repoList'))).toContain('inner'));
    await orca.send('graph2', 'g2', { type: 'switchRepo', payload: { path: inner } });
    await orca.send('graph2', 'g2', { type: 'switchRepo', payload: { path: repo } });
    await waitFor(() => expect(orca.messages('g2').filter(m => m.type === 'repoList').at(-1)?.payload).toMatchObject({ active: repo }));
    expect(orca.stateOf()).toMatchObject({ repo: inner });
  });

  it('shows what the tab of its repository read, and leaves a tab of another alone', async () => {
    const other = join(root, 'other');
    initRepo(other);
    commit(other, 'other one');
    const orca = await start();
    orca.state.workspaces.push({ id: 'w2', path: other, hostId: 'local' });
    await orca.openSidebar();
    await waitFor(() => expect(orca.ids('branches')).toEqual(['branch:main']));
    await orca.openGraph('g2', other, 'graph2');
    await orca.send('graph2', 'g2', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.messages('g2').some(m => m.type === 'logData')).toBe(true));

    const reads = vi.spyOn(GitService.prototype, 'branches');
    const readsHere = () => reads.mock.contexts.filter(git => (git as GitService).rootPath === repo).length;
    await orca.send('graph2', 'g2', { type: 'createBranch', payload: { name: 'elsewhere' } });
    await waitFor(() => expect(JSON.stringify(orca.messages('g2').filter(m => m.type === 'fullRefresh'))).toContain('elsewhere'));
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(readsHere()).toBe(0);
    expect(orca.ids('branches')).toEqual(['branch:main']);
  });
});

describe('its commands', () => {
  it('open their modal in the graph tab of the repository', async () => {
    const orca = await start();
    await orca.graphReady('g', repo);
    await orca.openSidebar();
    await waitFor(() => expect(orca.ids('branches')).toBeDefined());
    await orca.run('createBranch', 'branches');
    await waitFor(() => expect(orca.modals('g')).toEqual([{ modal: 'createBranch' }]));
  });

  it('acts on the named stash after the list shifted', async () => {
    stash('mine');
    const orca = await start({}, { autoRefresh: false });
    await orca.graphReady('g', repo);
    await orca.openSidebar();
    await orca.toggle('stashes', true);
    await waitFor(() => expect(orca.ids('stashes')).toHaveLength(1));
    const [id] = orca.ids('stashes')!;
    stash('newer');
    await orca.run('stashDrop', 'stashes', id);
    await waitFor(() => expect(orca.modals('g')).toMatchObject([{ modal: 'stashDrop', index: 1, message: expect.stringContaining('mine') as string }]));
  });

  it('says so when the item is gone, and runs nothing', async () => {
    runGit(repo, ['branch', 'gone']);
    const orca = await start({}, { autoRefresh: false });
    await orca.openSidebar();
    await waitFor(() => expect(orca.ids('branches')).toContain('branch:gone'));
    runGit(repo, ['branch', '-D', 'gone']);
    const checkout = vi.spyOn(GitService.prototype, 'checkout');
    await orca.run('checkoutBranch', 'branches', 'branch:gone');
    await waitFor(() => expect(orca.notices()).toEqual([text('sidebarItemGone', 'ko')]));
    expect(checkout).not.toHaveBeenCalled();
    await waitFor(() => expect(orca.ids('branches')).toEqual(['branch:main']));
  });

  it('checks out a branch and shows it', async () => {
    runGit(repo, ['branch', 'topic']);
    const orca = await start({}, { autoRefresh: false });
    await orca.openSidebar();
    await waitFor(() => expect(orca.ids('branches')).toContain('branch:topic'));
    await orca.run('checkoutBranch', 'branches', 'branch:topic');
    await waitFor(() => expect(orca.rows('branches')!.find(r => r.context === 'branch-current')?.id).toBe('branch:topic'));
  });

  it('refuses a command it does not have, and a session that is over', async () => {
    const orca = await start();
    await orca.openSidebar();
    await expect(orca.run('nothing', 'branches')).rejects.toThrow('gitGraphPlus.nothing');
    await orca.openSidebar('next');
    await expect(orca.run('refresh', 'branches')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('asks before it removes a remote', async () => {
    runGit(repo, ['remote', 'add', 'origin', 'https://example.com/a.git']);
    const orca = await start({}, { autoRefresh: false });
    await orca.openSidebar();
    await orca.toggle('remotes', true);
    await waitFor(() => expect(orca.ids('remotes')).toEqual(['remote:origin']));
    const remove = async (answer: (buttons: string[]) => string | null) => {
      const before = orca.tasks().length;
      await orca.run('removeRemote', 'remotes', 'remote:origin');
      await waitFor(() => expect(orca.tasks()).toHaveLength(before + 1));
      const { id, task } = orca.tasks().at(-1)!;
      expect(task).toMatchObject({ kind: 'ask', modal: true });
      await orca.request('side', 'gg.answer', { session: 'side', id, answer: answer(task.buttons as string[]) });
    };
    await remove(() => null);
    expect(runGit(repo, ['remote']).toString().trim()).toBe('origin');
    await remove(buttons => buttons[0]);
    await waitFor(() => expect(runGit(repo, ['remote']).toString().trim()).toBe(''));
    await waitFor(() => expect(orca.ids('remotes')).toEqual([]));
  });

  it('shows the branch clicked on in the graph', async () => {
    const orca = await start();
    await orca.graphReady('g', repo);
    await orca.openSidebar();
    await waitFor(() => expect(orca.ids('branches')).toEqual(['branch:main']));
    await orca.request('side', 'gg.sidebar.click', { session: 'side', view: 'branches', id: 'branch:main' });
    const hash = runGit(repo, ['rev-parse', 'HEAD']).toString().trim();
    await waitFor(() => expect(orca.messages('g').filter(m => m.type === 'revealCommit').map(m => m.payload?.hash)).toEqual([hash]));
  });

  it('opens a new graph tab for what it asks right after the old one was closed', async () => {
    const orca = await start();
    await orca.graphReady('g', repo);
    await orca.openSidebar();
    await waitFor(() => expect(orca.ids('branches')).toBeDefined());
    orca.close('graph');
    await orca.run('createBranch', 'branches');
    await waitFor(() => expect(orca.calls.some(([method]) => method === 'editor.open')).toBe(true));
    await orca.openGraph('g2', repo, 'graph2');
    await orca.send('graph2', 'g2', { type: 'getBranches' });
    await waitFor(() => expect(orca.modals('g2')).toEqual([{ modal: 'createBranch' }]));
    expect(orca.modals('g')).toEqual([]);
  });

  describe('a stash whose number has changed', () => {
    const shownThenMoved = async () => {
      stash('mine');
      const orca = await start({}, { autoRefresh: false });
      await orca.graphReady('g', repo);
      await orca.openSidebar();
      await orca.toggle('stashes', true);
      await waitFor(() => expect(orca.ids('stashes')).toHaveLength(1));
      const [id] = orca.ids('stashes')!;
      stash('newer');
      return { orca, id };
    };

    it('is dropped by its new number when another read overtakes the one for it', async () => {
      const { orca, id } = await shownThenMoved();
      const read = GitService.prototype.stashList;
      let calls = 0;
      vi.spyOn(GitService.prototype, 'stashList').mockImplementation(async function (this: GitService) {
        if (++calls === 2) await new Promise(resolve => setTimeout(resolve, 400));
        return read.call(this);
      });
      await orca.run('stashDrop', 'stashes', id);
      await orca.run('stashApply', 'stashes', 'stash:none');
      await waitFor(() => expect(orca.modals('g')).toMatchObject([{ index: 1 }]));
    });

    it('is left alone when the list cannot be read', async () => {
      const { orca, id } = await shownThenMoved();
      vi.spyOn(GitService.prototype, 'stashList').mockRejectedValue(new Error('git could not run'));
      await orca.run('stashDrop', 'stashes', id);
      await waitFor(() => expect(orca.notices()).toEqual([text('sidebarNotRead', 'ko')]));
      expect(orca.modals('g')).toEqual([]);
    });
  });
});
