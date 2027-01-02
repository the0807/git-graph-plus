import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { localRepoHost } from '../../../src/git/local-repo-host';
import { mkdirSync, readFileSync, rmSync } from 'fs';
import { basename, join } from 'path';
import { commit, initRepo, runGit } from '../../../src/git/__tests__/integration/helpers';
import { setGitBinaryPath } from '../../../src/git/git-binary';
import { ConflictPredictions } from '../../../src/panels/conflict-predictions';
import { MainPanel } from '../../../src/panels/MainPanel';
import activate, { deactivate } from '../main';
import type { JsonValue } from '../orca-api';
import { parseViewFile, type OpenRequest } from '../protocol';
import { text } from '../strings';
import { ColorThemeKind, EventEmitter, Uri, window } from '../vscode';
import { runInScope } from '../vscode/scope';
import { Workspaces } from '../workspaces';
import { fakeOrca } from './fake-orca';
import { makeTempDir } from '../../__tests__/temp-dir';

// The worker with the real MainPanel and git, behind a fake Orca.

let root: string;
let repo: string;
beforeEach(() => {
  root = makeTempDir('ggp-orca-');
  repo = join(root, '한글 #1 %20');
  initRepo(repo);
});
afterEach(async () => {
  deactivate();
  // git the panel started may still hold files open on Windows.
  await vi.waitFor(() => rmSync(root, { recursive: true, force: true }), { timeout: 10_000, interval: 200 });
});

async function start(hostId: string | null = 'local', stored: Record<string, JsonValue> | null = {}, settings = {}) {
  const orca = fakeOrca([{ id: 'w1', path: repo, hostId }], stored, settings);
  await activate(orca.api);
  const open = (session: string, panel = 'p1', resume?: OpenRequest['resume']) => orca.request(panel, 'gg.open', { session, repo, folder: repo, language: 'ko', theme: 'dark', resume });
  const ofType = (session: string, type: string) => orca.messages(session).filter(m => m.type === type);
  return { ...orca, open, ofType };
}

const waitFor = <T>(check: () => T) => vi.waitFor(check, { timeout: 20_000, interval: 50 });

describe('the graph tab', () => {
  it('shows a repository whose path has special characters', async () => {
    for (const name of ['one', 'two', 'three']) commit(repo, name);
    const orca = await start();
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'webviewReady' });
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.ofType('s1', 'logData')).toHaveLength(1));
    const { commits } = orca.ofType('s1', 'logData')[0].payload as { commits: Array<{ subject: string }> };
    expect(commits.map(c => c.subject)).toEqual(['three', 'two', 'one']);
    expect(orca.ofType('s1', 'setLocale').at(-1)?.payload).toMatchObject({ locale: 'ko' });
    expect(orca.violations).toEqual([]);
  });

  it('keeps the session opened last when an earlier open of the tab ends after it', async () => {
    const orca = await start();
    const { at } = Workspaces.prototype;
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    vi.spyOn(Workspaces.prototype, 'at').mockImplementationOnce(async function (this: Workspaces, place) {
      await held;
      return at.call(this, place);
    });
    const early = orca.open('s1').then(() => 'opened', () => 'over');
    await orca.open('s2');
    release();
    expect(await early).toBe('over');
    expect(await orca.request('p1', 'gg.ping', { session: 's2' })).toMatchObject({ status: 'alive' });
  });

  it('sends 10,000 commits within the limits', async () => {
    const script = Array.from({ length: 10_000 }, (_, i) =>
      `commit refs/heads/main\ncommitter A <a@example.com> ${1_700_000_000 + i} +0000\ndata <<E\ncommit ${i}\nE\n`).join('');
    runGit(repo, ['fast-import', '--quiet'], script);
    const orca = await start();
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'getLog', payload: { limit: 10_000 } });
    await waitFor(() => expect(orca.ofType('s1', 'logData')).toHaveLength(1));
    expect((orca.ofType('s1', 'logData')[0].payload as { commits: unknown[] }).commits).toHaveLength(10_000);
    expect(orca.violations).toEqual([]);
  });

  it('opens an empty graph for a repository without commits', async () => {
    const orca = await start();
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.ofType('s1', 'logData')).toHaveLength(1));
    expect((orca.ofType('s1', 'logData')[0].payload as { commits: unknown[] }).commits).toEqual([]);
    expect(orca.ofType('s1', 'error')).toEqual([]);
  });

  it('says so when git is not installed', async () => {
    const orca = await start();
    setGitBinaryPath(join(root, 'no-git'));
    try {
      await expect(orca.open('s1')).rejects.toThrow(text('gitNotFound', 'ko'));
    } finally {
      setGitBinaryPath(undefined);
    }
  });

  it.each([['another path', 'local'], ['an SSH workspace with the same path, out of view', 'ssh:1']])('refuses %s', async (what, hostId) => {
    const orca = await start(hostId);
    if (hostId !== 'local') orca.state.focused = undefined;
    const target = what === 'another path' ? root : repo;
    await expect(orca.request('p1', 'gg.open', { session: 's1', repo: target, folder: target, language: 'ko', theme: 'dark' })).rejects.toThrow(text('unknownRepository', 'ko'));
  });

  it('keeps two tabs apart', async () => {
    commit(repo, 'in one');
    const other = join(root, 'other');
    initRepo(other);
    commit(other, 'in other');
    const orca = await start(null);
    orca.state.workspaces.push({ id: 'w2', path: other, hostId: null });
    await orca.open('s1', 'p1');
    await orca.request('p2', 'gg.open', { session: 's2', repo: other, folder: other, language: 'ko', theme: 'dark' });
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await orca.send('p2', 's2', { type: 'getLog', payload: {} });
    for (const [session, subject, path] of [['s1', 'in one', repo], ['s2', 'in other', other]]) {
      await waitFor(() => expect(orca.ofType(session, 'logData')).toHaveLength(1));
      expect((orca.ofType(session, 'logData')[0].payload as { commits: Array<{ subject: string }> }).commits.map(c => c.subject)).toEqual([subject]);
      // The dropdown offers this tab's workspace only.
      await waitFor(() => expect(orca.ofType(session, 'repoList').at(-1)?.payload).toMatchObject({ active: path, repos: [{ path }] }));
      expect(await orca.request('p', 'gg.ping', { session })).toMatchObject({ status: 'alive' });
    }
  });

  it('sends a failure and a notice only to the tab that caused them', async () => {
    commit(repo, 'one');
    const orca = await start();
    await orca.open('s1', 'p1');
    await orca.open('s2', 'p2');
    await orca.send('p1', 's1', { type: 'deleteBranch', payload: { name: 'missing' } });
    await orca.send('p1', 's1', { type: 'showNotification', payload: { message: 'hello' } });
    await waitFor(() => {
      expect(orca.ofType('s1', 'error')).toHaveLength(1);
      expect(orca.eventsOf('gg.notify')).toEqual([{ session: 's1', level: 'info', message: 'hello' }]);
    });
    expect(orca.eventsOf('gg.notify', 'p2')).toEqual([]);
    expect(orca.ofType('s2', 'error')).toEqual([]);
  });

  it('shows a change in both tabs of one repository', async () => {
    commit(repo, 'one');
    const orca = await start();
    for (const [session, tab] of [['s1', 'p1'], ['s2', 'p2']]) {
      await orca.open(session, tab);
      await orca.send(tab, session, { type: 'getLog', payload: {} });
      await waitFor(() => expect(orca.ofType(session, 'logData')).toHaveLength(1));
    }
    let n = 0;
    await vi.waitFor(() => {
      commit(repo, `outside ${++n}`);
      for (const session of ['s1', 's2']) expect(JSON.stringify(orca.ofType(session, 'fullRefresh'))).toContain('outside');
    }, { timeout: 25_000, interval: 2_500 });
  });

  it('shows what was merged on the remote by itself', async () => {
    commit(repo, 'one');
    const remote = join(root, 'remote.git');
    runGit(root, ['clone', '-q', '--bare', repo, remote]);
    runGit(repo, ['remote', 'add', 'upstream', remote]);
    const merged = runGit(remote, ['-c', 'user.name=A', '-c', 'user.email=a@example.com', 'commit-tree', '-p', 'main', '-m', 'merged on the web', 'main^{tree}']).trim();
    runGit(remote, ['update-ref', 'refs/heads/main', merged]);
    const orca = await start('local', {}, { autoFetch: 'true' });
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(JSON.stringify(orca.ofType('s1', 'fullRefresh'))).toContain('merged on the web'));
  });

  it('says when an action has finished, also a failed one, but not for a view request', async () => {
    commit(repo, 'one');
    runGit(repo, ['tag', 'v1']);
    const orca = await start();
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await orca.send('p1', 's1', { type: 'deleteTag', payload: { name: 'v1' } });
    await orca.send('p1', 's1', { type: 'deleteBranch', payload: { name: 'missing' } });
    await waitFor(() => expect(orca.ofType('s1', 'gg.done').map(m => (m as unknown as { seq: number }).seq).sort()).toEqual([2, 3]));
  });

  it('ends the session a tab had before', async () => {
    const orca = await start();
    await orca.open('s1', 'p1');
    await orca.open('s2', 'p1');
    expect(await orca.request('p1', 'gg.ping', { session: 's1' })).toEqual({ status: 'unknown' });
    expect(await orca.request('p1', 'gg.ping', { session: 's2' })).toMatchObject({ status: 'alive' });
    await expect(orca.send('p1', 's1', { type: 'getLog', payload: {} })).rejects.toMatchObject({ code: 'conflict' });
  });

  it('refreshes with the same filters when a tab reconnects', async () => {
    commit(repo, 'one');
    const orca = await start();
    await orca.open('s1');
    runGit(repo, ['checkout', '-q', '-b', 'topic']);
    commit(repo, 'on topic');
    await orca.open('s2', 'p1', { getLog: { type: 'getLog', payload: { branches: ['main'] } }, repo });
    await waitFor(() => expect(orca.ofType('s2', 'fullRefresh')).toHaveLength(1));
    const { logData } = orca.ofType('s2', 'fullRefresh')[0].payload as { logData: { commits: Array<{ subject: string }> } };
    expect(logData.commits.map(c => c.subject)).toEqual(['one']);
  });

  it('refreshes when the repository changes on disk', async () => {
    commit(repo, 'one');
    const orca = await start();
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.ofType('s1', 'logData')).toHaveLength(1));
    let n = 0;
    // The OS may take a moment to start delivering changes.
    await vi.waitFor(() => {
      commit(repo, `outside ${++n}`);
      expect(JSON.stringify(orca.ofType('s1', 'fullRefresh'))).toContain('outside');
    }, { timeout: 25_000, interval: 2_500 });
  });

  it('shows a message from the shared code in the tab', async () => {
    commit(repo, 'one');
    const orca = await start();
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'showNotification', payload: { message: 'hello' } });
    await waitFor(() => expect(orca.eventsOf('gg.notify', 'p1')).toEqual([{ session: 's1', level: 'info', message: 'hello' }]));
  });

  it('applies a changed setting in every tab, and names one it cannot read', async () => {
    const orca = await start('local', {}, { graphColors: '[' });
    await orca.open('s1', 'p1');
    await orca.open('s2', 'p2');
    await orca.changeSetting('graphStyle', 'angular');
    await orca.changeSetting('branchColors', '{}');
    for (const [session, tab] of [['s1', 'p1'], ['s2', 'p2']]) {
      expect(orca.ofType(session, 'setGraphStyle').at(-1)?.payload).toEqual({ style: 'angular' });
      expect(orca.eventsOf('gg.notify', tab).map(n => n.message)).toEqual(
        ['Graph Colors', 'Branch Colors'].map(title => text('invalidSetting', 'ko', title)));
    }
  });

  it('names the entry of a setting it cannot use', async () => {
    const orca = await start('local', {}, { graphColors: '["#fff", "red"]' });
    await orca.open('s1');
    expect(orca.eventsOf('gg.notify', 'p1').map(n => n.message)).toEqual([text('invalidSettingEntry', 'ko', 'Graph Colors', '"red"')]);
  });

  it('opens without what was saved when Orca cannot read it, and says so once', async () => {
    const orca = await start('local', null);
    await orca.open('s1');
    await orca.open('s2', 'p2');
    expect(orca.eventsOf('gg.notify')).toEqual([{ session: 's1', level: 'warning', message: text('storageUnreadable', 'ko') }]);
    expect(orca.logs.join('\n')).toContain('could not be read');
  });

  it('follows the theme of each tab', async () => {
    const orca = await start();
    const kinds = (session: string) => orca.ofType(session, 'setFileIconTheme').map(m => m.payload?.kind);
    await orca.request('p1', 'gg.open', { session: 's1', repo, folder: repo, language: 'ko', theme: 'light' });
    await orca.open('s2', 'p2');
    await orca.send('p1', 's1', { type: 'webviewReady' });
    await orca.send('p2', 's2', { type: 'webviewReady' });
    await waitFor(() => expect([kinds('s1'), kinds('s2')]).toEqual([['light'], ['dark']]));
    await orca.request('p1', 'gg.theme', { session: 's1', theme: 'dark' });
    await waitFor(() => expect(kinds('s1')).toEqual(['light', 'dark']));
    expect(kinds('s2')).toEqual(['dark']);
    // The tab adds the icons itself; sending them would take a megabyte.
    expect(orca.ofType('s1', 'setFileIconTheme')[0].payload?.theme).toBeNull();
  });

  it('opens the repository around the open folder', async () => {
    commit(repo, 'one');
    const folder = join(repo, 'packages', 'a');
    mkdirSync(folder, { recursive: true });
    const orca = await start();
    orca.state.workspaces[0].path = folder;
    await orca.commands.get('open')!();
    const [, params] = orca.calls.find(([method]) => method === 'editor.open')!;
    const view = parseViewFile(readFileSync(join(folder, (params as { path: string }).path), 'utf8'));
    expect(view.folder).toBe(folder);
    await orca.request('p1', 'gg.open', { session: 's1', ...view, language: 'ko', theme: 'dark' });
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(JSON.stringify(orca.ofType('s1', 'logData'))).toContain('"subject":"one"'));
    await waitFor(() => expect(orca.ofType('s1', 'repoList').at(-1)?.payload).toMatchObject({ active: repo }));
  });

  it('offers every repository of a folder that is none itself', async () => {
    const other = join(root, 'other');
    initRepo(other);
    const orca = await start();
    orca.state.workspaces[0].path = root;
    await orca.request('p1', 'gg.open', { session: 's1', repo: other, folder: root, language: 'ko', theme: 'dark' });
    await orca.send('p1', 's1', { type: 'webviewReady' });
    await waitFor(() => {
      const { active, repos } = orca.ofType('s1', 'repoList').at(-1)!.payload as { active: string; repos: Array<{ path: string }> };
      expect(active).toBe(other);
      expect(repos.map(r => r.path).sort()).toEqual([other, repo].sort());
    });
  });

  it('refuses a repository that has nothing to do with the open folder', async () => {
    const other = join(root, 'other');
    initRepo(other);
    const orca = await start();
    for (const view of [{ repo: other, folder: repo }, { repo, folder: other }]) {
      await expect(orca.request('p1', 'gg.open', { session: 's1', ...view, language: 'ko', theme: 'dark' })).rejects.toThrow(text('unknownRepository', 'ko'));
    }
  });

  it('says where the settings are', async () => {
    const orca = await start();
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'openExtensionSettings' });
    expect(orca.eventsOf('gg.notify', 'p1').map(n => n.message)).toEqual([text('settingsLocation', 'ko')]);
  });

  it('opens Orca\'s source control', async () => {
    commit(repo, 'one');
    const orca = await start();
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'openScmView' });
    await waitFor(() => expect(orca.calls).toContainEqual(['commands.run', { action: 'sidebar.sourceControl.toggle' }]));
  });

  it('answers a ping with the last message it posted', async () => {
    const orca = await start();
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.ofType('s1', 'logData')).toHaveLength(1));
    const reply = await orca.request('p1', 'gg.ping', { session: 's1' });
    expect(reply).toEqual({ status: 'alive', seq: orca.messages('s1').length });
  });

  it('does not show one tab with the filters of another', async () => {
    commit(repo, 'base');
    runGit(repo, ['checkout', '-q', '-b', 'topic']);
    commit(repo, 'on topic');
    const orca = await start();
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'getLog', payload: { branches: ['main'] } });
    await waitFor(() => expect(orca.ofType('s1', 'logData')).toHaveLength(1));
    await orca.open('s2', 'p2');
    await orca.send('p2', 's2', { type: 'getLog', payload: {} });
    await waitFor(() => expect(orca.ofType('s2', 'logData')).toHaveLength(1));
    const { commits } = orca.ofType('s2', 'logData')[0].payload as { commits: Array<{ subject: string }> };
    expect(commits.map(c => c.subject)).toEqual(['on topic', 'base']);
  });

  it('does not resume in a repository outside the opened one', async () => {
    commit(repo, 'one');
    const other = join(root, 'other');
    initRepo(other);
    const orca = await start();
    await orca.open('s1', 'p1', { getLog: { type: 'getLog', payload: { branches: ['gone'] } }, repo: other });
    await waitFor(() => expect(orca.ofType('s1', 'fullRefresh')).toHaveLength(1));
    await waitFor(() => expect(orca.ofType('s1', 'repoList').at(-1)?.payload).toMatchObject({ active: repo }));
    const { logData } = orca.ofType('s1', 'fullRefresh')[0].payload as { logData: { commits: unknown[] } };
    expect(logData.commits).toHaveLength(1);
  });

  it('ends a session that lost a request, so the tab reconnects', async () => {
    const orca = await start();
    await orca.open('s1');
    await expect(orca.request('p1', 'gg.send', { session: 's1', seq: 2, index: 0, total: 1, gzip: false, part: '{}' })).rejects.toMatchObject({ code: 'conflict' });
    expect(await orca.request('p1', 'gg.ping', { session: 's1' })).toEqual({ status: 'unknown' });
  });
});

describe('what only the tab can do', () => {
  const tasks = (orca: Awaited<ReturnType<typeof start>>) => orca.messages('s1').filter(m => m.type === 'gg.task') as unknown as Array<{ id: number; task: Record<string, unknown> }>;

  it('copies there, and says so only once it is done', async () => {
    const orca = await start();
    await orca.open('s1');
    const sendCopy = () => orca.send('p1', 's1', { type: 'copyToClipboard', payload: { text: 'abc' } });
    await sendCopy();
    await waitFor(() => expect(tasks(orca)).toMatchObject([{ task: { kind: 'copy', text: 'abc' } }]));
    expect(orca.ofType('s1', 'operationComplete')).toEqual([]);
    await orca.request('p1', 'gg.answer', { session: 's1', id: tasks(orca)[0].id, answer: 'done' });
    await waitFor(() => expect(orca.ofType('s1', 'operationComplete')).toHaveLength(1));

    await sendCopy();
    await waitFor(() => expect(tasks(orca)).toHaveLength(2));
    await orca.request('p1', 'gg.answer', { session: 's1', id: tasks(orca)[1].id, answer: null });
    await waitFor(() => expect(orca.ofType('s1', 'error').at(-1)?.payload).toMatchObject({ message: text('notCopied', 'ko') }));
    expect(orca.ofType('s1', 'operationComplete')).toHaveLength(1);
  });

  it('ends a question when its tab closes', async () => {
    const orca = await start();
    await orca.open('s1');
    // Asked from a handler, so in the tab's own scope.
    let asked: Promise<string | undefined> | undefined;
    const send = vi.spyOn(ConflictPredictions.prototype, 'cancel').mockImplementation(() => {
      asked = window.showErrorMessage('Sure?', { modal: true }, 'Yes');
    });
    await orca.send('p1', 's1', { type: 'cancelConflictPrediction', payload: { requestId: 'r' } });
    await waitFor(() => expect(tasks(orca)[0]).toMatchObject({ task: { kind: 'ask', message: 'Sure?', modal: true, buttons: ['Yes'] } }));
    send.mockRestore();
    await orca.open('s2');
    expect(await asked).toBeUndefined();
  });
});

describe('a request from outside the graph tabs', () => {
  const uri = Uri.file('/');
  /** Runs as the sidebar of a folder does. */
  const from = (folder: string, run: () => void) => runInScope({ folder, host: localRepoHost, themeKind: ColorThemeKind.Dark, themeChanged: new EventEmitter(), notify: () => {}, runTask: async () => null }, run);
  const viewFileOf = (folder: string) => `.git/git-graph-plus/${basename(folder)}.gitgraphplus`;

  it('shows a modal in the tab of its repository, brought to the front', async () => {
    const other = join(root, 'other');
    initRepo(other);
    const orca = await start();
    orca.state.workspaces.push({ id: 'w2', path: other, hostId: null });
    await orca.open('s1', 'p1');
    await orca.request('p2', 'gg.open', { session: 's2', repo: other, folder: other, language: 'ko', theme: 'dark' });
    await orca.send('p1', 's1', { type: 'getBranches' });
    await orca.send('p2', 's2', { type: 'getBranches' });
    // Handled in the background.
    await waitFor(() => expect([...orca.ofType('s1', 'branchData'), ...orca.ofType('s2', 'branchData')]).toHaveLength(2));
    from(other, () => MainPanel.showModalWithPanel(uri, other, { modal: 'fetch' }));
    await waitFor(() => expect(orca.ofType('s2', 'showModal')).toHaveLength(1));
    await waitFor(() => expect(orca.calls).toContainEqual(['editor.open', { workspaceId: 'w2', path: viewFileOf(other) }]));
    expect(orca.ofType('s1', 'showModal')).toEqual([]);
  });

  it('opens the tab it needs, also one that only has to reconnect', async () => {
    const orca = await start();
    from(repo, () => MainPanel.showModalWithPanel(uri, repo, { modal: 'fetch' }));
    await waitFor(() => expect(orca.calls).toContainEqual(['editor.open', { workspaceId: 'w1', path: viewFileOf(repo) }]));
    // The webview was running already: it sends no getBranches of its own.
    await orca.open('s1', 'p1', { getLog: null, repo });
    await waitFor(() => expect(orca.ofType('s1', 'showModal')).toHaveLength(1));
    await orca.send('p1', 's1', { type: 'getBranches' });
    await waitFor(() => expect(orca.ofType('s1', 'branchData')).not.toHaveLength(0));
    expect(orca.ofType('s1', 'showModal')).toHaveLength(1);
  });

  it('opens the tab on the repository asked for, not the one the folder opens with', async () => {
    const inner = join(repo, 'inner');
    initRepo(inner);
    const orca = await start();
    from(repo, () => MainPanel.showModalWithPanel(uri, inner, { modal: 'fetch' }));
    await orca.open('s1');
    await orca.send('p1', 's1', { type: 'getBranches' });
    await waitFor(() => expect(orca.ofType('s1', 'showModal')).toHaveLength(1));
    await waitFor(() => expect(orca.ofType('s1', 'repoList').at(-1)?.payload).toMatchObject({ active: inner }));
  });
});

describe('the open command', () => {
  it('opens the view file of the focused workspace', async () => {
    const orca = await start();
    await orca.commands.get('open')!();
    expect(orca.calls).toContainEqual(['editor.open', { workspaceId: 'w1', path: '.git/git-graph-plus/한글 #1 %20.gitgraphplus' }]);
  });

  it('explains why a workspace cannot be opened, in the language of the last tab', async () => {
    const orca = await start('ssh:1', { language: 'ko' });
    const run = async () => orca.commands.get('open')!();
    await expect(run()).rejects.toThrow(text('serverNotChosen', 'ko'));
    const empty = join(root, 'empty');
    mkdirSync(empty);
    orca.state.workspaces = [{ id: 'w1', path: empty, hostId: 'local' }];
    await expect(run()).rejects.toThrow(text('notARepository', 'ko'));
    orca.state.focused = undefined;
    await expect(run()).rejects.toThrow(text('noWorkspace', 'ko'));
  });
});
