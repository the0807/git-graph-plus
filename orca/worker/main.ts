import { homedir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { MainPanel } from '../../src/panels/MainPanel';
import { isGitAvailable } from '../../src/git/git-binary';
import { setRepoHostSource } from '../../src/git/current-host';
import { localRepoHost } from '../../src/git/local-repo-host';
import { setHostActions } from '../../src/host/host-actions';
import { runInBackground } from '../../src/utils/background';
import { initL10n } from '../../src/utils/l10n';
import { setLogSink } from '../../src/utils/log';
import { samePath } from '../../src/utils/path';
import { userCacheDir } from './cache-dir';
import { PostQueue, WorkerChannel } from './channel';
import { GraphTabs, isLocal } from './graph-tabs';
import type { OrcaWorkerApi, OrcaWorkspace, PanelRequestContext } from './orca-api';
import type { Events, Requests } from './protocol';
import { GraphSession } from './session';
import { Sessions, type TabSession } from './sessions';
import { connectSettings, JSON_SETTINGS, type JsonSetting, type SettingProblem } from './settings';
import { SidebarLayouts } from './sidebar-layouts';
import { SidebarSession } from './sidebar-session';
import { orcaHostActions } from './host-actions';
import { loadMemento } from './state';
import { text, type StringKey } from './strings';
import { ColorThemeKind, connectHost, EventEmitter, setLanguage, Uri, type CompatHost } from './vscode';
import { currentScope, runInScope, type PanelScope } from './vscode/scope';
import { findRepo, mayOpen } from './workspace-repo';

/** The plugin folder: the bundle is at its root. */
const ROOT = dirname(fileURLToPath(import.meta.url));

/** The language of the last graph tab, for a command run before one is open. */
const LANGUAGE_KEY = 'language';

const THEME_KIND = { light: ColorThemeKind.Light, dark: ColorThemeKind.Dark };

/** Orca passes `code` on to the tab, which then reconnects. */
const sessionOver = () => Object.assign(new Error('The session is over'), { code: 'conflict' });

const remoteProblem = ({ hostId }: OrcaWorkspace): StringKey => (hostId?.startsWith('ssh:') ? 'sshNotSupportedYet' : 'notSupportedYet');

let endSessions = () => {};

/** Orca calls it before it stops the worker. */
export function deactivate(): void {
  endSessions();
}

/** Orca starts the worker for the plugin's first command or graph tab. */
export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  setLogSink(message => orca.log(message));
  const [memento, language, layouts] = await Promise.all([
    loadMemento(orca.storage), orca.storage.get(LANGUAGE_KEY), SidebarLayouts.load(orca.storage),
  ]);

  const post = <K extends keyof Events>(event: K, payload: Events[K], panel: string) => orca.panels.post(event, payload, { panel });
  const handle = <K extends keyof Requests>(
    name: K, handler: (input: Requests[K]['input'], context: PanelRequestContext) => Promise<Requests[K]['output']>,
  ) => orca.panels.handle(name, (input, context) => handler(input as Requests[K]['input'], context));

  const sessions = new Sessions();
  endSessions = () => sessions.dispose();
  const queue = new PostQueue(chunks => {
    const session = sessions.get(chunks[0].session);
    if (!session) return;
    post('gg.msg', { chunks }, session.tab);
    for (const chunk of chunks) {
      if (chunk.index === chunk.total - 1) session.posted = chunk.seq;
    }
  });

  const host: CompatHost = {
    language: typeof language === 'string' ? language : 'en',
    root: ROOT,
    openSourceControl: async () => {
      // Despite the name it leaves a shown Source Control open.
      await orca.host.call('commands.run', { action: 'sidebar.sourceControl.toggle' });
    },
    log: message => orca.log(message),
  };
  connectHost(host);
  setRepoHostSource(() => currentScope()?.host ?? localRepoHost);
  setHostActions(orcaHostActions(orca));
  initL10n(ROOT);
  MainPanel.setGlobalState(memento);
  MainPanel.setAvatarCacheDir(join(userCacheDir(process.platform, process.env, homedir()), 'avatars'));
  const notifyInvalid = (key: JsonSetting, problem: SettingProblem, session: TabSession) => post('gg.notify', {
    session: session.id, level: 'warning', message: problem === null
      ? text('invalidSetting', host.language, JSON_SETTINGS[key].title)
      : text('invalidSettingEntry', host.language, JSON_SETTINGS[key].title, problem),
  }, session.tab);
  const settings = await connectSettings(orca.settings, (key, problem) => {
    for (const session of sessions.all()) if (session.graph) notifyInvalid(key, problem, session);
  });

  const fail = (key: StringKey) => new Error(text(key, host.language));
  const tabs = new GraphTabs(orca, sessions, fail);
  MainPanel.setPanelHost(tabs);

  const useLanguage = (next: string) => {
    if (next === host.language) return;
    setLanguage(next);
    runInBackground(orca.storage.set(LANGUAGE_KEY, next), 'saving the language');
  };
  const notifyTo = (session: string, tab: string): PanelScope['notify'] => (level, message) => {
    if (sessions.get(session)) post('gg.notify', { session, level, message }, tab);
  };

  handle('gg.open', async (request, { panel }) => {
    useLanguage(request.language);
    // The path comes from a file anyone could have committed: open only what
    // the user has open in Orca.
    const { workspaces } = await orca.host.call('workspace.list');
    if (!workspaces.some(w => isLocal(w) && samePath(w.path, request.folder))) throw fail('unknownRepository');
    if (!await mayOpen(request.folder, request.repo)) throw fail('unknownRepository');
    if (!await isGitAvailable()) throw fail('gitNotFound');
    const { resume } = request;
    const wanted = tabs.takeWanted(request.folder);
    // The dropdown leads to what is in the folder and in the repository.
    const leadsTo = async (path: string) => await mayOpen(request.folder, path) || mayOpen(request.repo, path);
    const other = wanted ?? resume?.repo;
    const repo = other && await leadsTo(other) ? other : request.repo;

    sessions.ofTab(panel.id)?.dispose();
    const { session: id } = request;
    const session = new GraphSession(id, panel.id, new WorkerChannel(id, queue), () => {
      runInBackground(tabs.openFolder(request.folder), 'showing the graph tab');
    }, () => {
      queue.drop(id);
      sessions.remove(id);
    });
    sessions.add(session);
    const scope: PanelScope = {
      folder: request.folder,
      host: localRepoHost,
      themeKind: THEME_KIND[request.theme],
      themeChanged: new EventEmitter(),
      notify: notifyTo(id, panel.id),
      runTask: task => session.tasks.run(task),
    };
    session.scope = scope;
    runInScope(scope, () => {
      const graph = MainPanel.openPanel(session.panel, Uri.file(ROOT), repo);
      session.graph = graph;
      if (!resume) return;
      if (repo !== resume.repo) {
        graph.post({ type: 'repoChanged', payload: { what: 'repo' } });
      } else if (resume.getLog) {
        // Before the refresh: it sets the filters the refresh uses.
        void session.deliver(resume.getLog);
      }
      graph.resumeMounted();
      runInBackground(graph.postRefresh(), 'refresh after a reconnect');
    });
    if (!resume) {
      for (const [key, problem] of settings.invalid) notifyInvalid(key, problem, session);
    }
    return null;
  });

  const sidebars = () => sessions.all().filter(session => session instanceof SidebarSession);
  MainPanel.onSidebarRefresh = (data, repo) => {
    for (const sidebar of sidebars()) if (sidebar.repo && samePath(sidebar.repo, repo)) sidebar.showPanelData(data);
  };
  // Called in the graph tab that changed its repository.
  MainPanel.onRepoChange = repo => {
    const folder = currentScope()?.folder;
    for (const sidebar of sidebars()) if (folder && samePath(sidebar.folder, folder)) sidebar.showRepo(repo);
  };

  /** What the sidebar shows for the workspace in view, or why it can't. */
  const sidebarRepo = async (workspaceId: string | null): Promise<{ folder: string; repo: string } | StringKey> => {
    const { workspaces } = await orca.host.call('workspace.list');
    const workspace = workspaces.find(w => w.id === workspaceId);
    if (!workspace) return 'noWorkspace';
    if (!isLocal(workspace)) return remoteProblem(workspace);
    if (!await isGitAvailable()) return 'gitNotFound';
    const { path: folder } = workspace;
    const shown = sessions.all().find(({ graph, scope }) => graph && scope && samePath(scope.folder, folder))?.graph?.repoPath;
    const repo = shown ?? await findRepo(folder);
    return repo ? { folder, repo } : 'notARepository';
  };

  /** By panel: the session being opened last. */
  const opening = new Map<string, string>();
  handle('gg.sidebar.open', async ({ session: id, workspaceId, language: next }, { panel }) => {
    useLanguage(next);
    opening.set(panel.id, id);
    const found = await sidebarRepo(workspaceId);
    // The person has moved on to another workspace meanwhile.
    if (opening.get(panel.id) !== id) throw sessionOver();
    opening.delete(panel.id);
    sessions.ofTab(panel.id)?.dispose();
    const session = new SidebarSession(id, panel.id, new WorkerChannel(id, queue), {
      root: ROOT, layouts, folder: typeof found === 'string' ? '' : found.folder, host: localRepoHost,
      notify: notifyTo(id, panel.id),
      readByGraph: repo => tabs.showing(repo).length > 0,
      itemGone: () => text('sidebarItemGone', host.language),
      endClosedTabs: () => sessions.endClosedTabs(),
      notRead: () => text('sidebarNotRead', host.language),
    }, () => {
      queue.drop(id);
      sessions.remove(id);
    });
    sessions.add(session);
    if (typeof found === 'string') session.showNoRepo(text(found, host.language));
    else session.showRepo(found.repo);
    return null;
  });

  const sidebarOf = (id: string): SidebarSession => {
    sessions.heard(id);
    const session = sessions.get(id);
    if (!(session instanceof SidebarSession)) throw sessionOver();
    return session;
  };
  handle('gg.sidebar.toggle', async ({ session, view, id, open }) => {
    await sidebarOf(session).toggle(view, id, open);
    return null;
  });
  handle('gg.sidebar.run', async ({ session, view, id, command }) => {
    sidebarOf(session).run(command, view, id);
    return null;
  });
  handle('gg.sidebar.click', async ({ session, view, id }) => {
    sidebarOf(session).click(view, id);
    return null;
  });

  handle('gg.send', async chunk => {
    sessions.heard(chunk.session);
    if (!sessions.get(chunk.session)?.receive(chunk)) throw sessionOver();
    return null;
  });

  handle('gg.theme', async request => {
    sessions.heard(request.session);
    const scope = sessions.get(request.session)?.scope;
    if (!scope) throw sessionOver();
    scope.themeKind = THEME_KIND[request.theme];
    scope.themeChanged.fire(undefined);
    return null;
  });

  handle('gg.ping', async request => {
    sessions.heard(request.session);
    const session = sessions.get(request.session);
    return session ? { status: 'alive', seq: session.posted } : { status: 'unknown' };
  });

  handle('gg.answer', async ({ session, id, answer }) => {
    sessions.heard(session);
    sessions.get(session)?.tasks.answer(id, answer);
    return null;
  });

  orca.commands.register('open', async () => {
    const [context, { workspaces }] = await Promise.all([
      orca.host.call('workspace.readContext'), orca.host.call('workspace.list'),
    ]);
    const workspace = workspaces.find(w => w.id === context?.workspaceId);
    if (!workspace) throw fail('noWorkspace');
    if (!isLocal(workspace)) throw fail(remoteProblem(workspace));
    await tabs.openWorkspace(workspace);
  });
}
