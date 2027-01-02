import { homedir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { MainPanel } from '../../src/panels/MainPanel';
import { isGitAvailable } from '../../src/git/git-binary';
import { currentRepoHost, setRepoHostSource } from '../../src/git/current-host';
import { setHostActions } from '../../src/host/host-actions';
import type { RepoHost } from '../../src/git/repo-host';
import { runInBackground } from '../../src/utils/background';
import { errorMessageOf } from '../../src/utils/error-message';
import { initL10n } from '../../src/utils/l10n';
import { setLogSink } from '../../src/utils/log';
import { samePath } from '../../src/utils/path';
import { AutoFetch } from './auto-fetch';
import { userCacheDir } from './cache-dir';
import { PostQueue, WorkerChannel } from './channel';
import { GraphTabs, placeOfScope } from './graph-tabs';
import { findOrcaCli, OrcaCliError, orcaCli, type OrcaCli } from './orca-cli';
import { openStorage } from './open-storage';
import type { OrcaWorkerApi, PanelRequestContext } from './orca-api';
import { isLocal, isOnServer, isPairedHost, placeOnThisComputer, samePlace, type Place } from './place';
import type { Events, OpenRequest, Requests, ServerState } from './protocol';
import { onPlaceOf, serverProblem, ServerUnavailableError } from './server-problem';
import { GraphSession } from './session';
import { Sessions, type TabSession } from './sessions';
import { connectSettings, JSON_SETTINGS, type JsonSetting, type SettingProblem } from './settings';
import { SidebarLayouts } from './sidebar-layouts';
import { SidebarSession } from './sidebar-session';
import { FolderNotOnServerError, Servers, type ServerOptions } from './ssh/servers';
import { orcaHostActions } from './host-actions';
import { loadMemento } from './state';
import { text, type StringKey } from './strings';
import { ColorThemeKind, connectHost, EventEmitter, setLanguage, Uri, type CompatHost } from './vscode';
import { currentHost, currentScope, runInScope, type PanelScope } from './vscode/scope';
import { Workspaces } from './workspaces';
import { findRepo, mayOpen } from './workspace-repo';
import { WslHosts } from './wsl/wsl-hosts';

/** The plugin folder: the bundle is at its root. */
const ROOT = dirname(fileURLToPath(import.meta.url));

/** The language of the last graph tab, for a command run before one is open. */
const LANGUAGE_KEY = 'language';

const THEME_KIND = { light: ColorThemeKind.Light, dark: ColorThemeKind.Dark };

/** Orca passes `code` on to the tab, which then reconnects. */
const sessionOver = () => Object.assign(new Error('The session is over'), { code: 'conflict' });

let endSessions = () => {};

/** Orca calls it before it stops the worker. */
export function deactivate(): void {
  endSessions();
}

/** Orca starts the worker for the plugin's first command or graph tab. */
export default function activate(orca: OrcaWorkerApi): Promise<void> {
  return start(orca, { cli: orcaCli(findOrcaCli(process.env, process.platform, (process as { resourcesPath?: string }).resourcesPath)) });
}

/** What the tests replace. */
interface StartOptions extends Omit<ServerOptions, 'nameOf'> {
  cli: OrcaCli;
  connectWsl?: ConstructorParameters<typeof WslHosts>[0];
  platform?: NodeJS.Platform;
}

export async function start(orca: OrcaWorkerApi, { cli, connectWsl, platform = process.platform, ...connecting }: StartOptions): Promise<void> {
  setLogSink(message => orca.log(message));
  const nameOf = async (hostId: string) => {
    const servers = isPairedHost(hostId) ? await cli.environments() : (await cli.sshHosts()).map(({ id, name }) => ({ host: `ssh:${id}`, name }));
    return servers.find(({ host }) => host === hostId)?.name ?? null;
  };
  const { storage, isReadable } = await openStorage(orca.storage);
  const [memento, language, layouts, servers] = await Promise.all([
    loadMemento(storage), storage.get(LANGUAGE_KEY), SidebarLayouts.load(storage), Servers.load(storage, { nameOf, ...connecting }),
  ]);
  const wsl = new WslHosts(connectWsl);
  const workspaces = new Workspaces(orca, cli, platform);

  const post = <K extends keyof Events>(event: K, payload: Events[K], panel: string) => orca.panels.post(event, payload, { panel });
  const handle = <K extends keyof Requests>(
    name: K, handler: (input: Requests[K]['input'], context: PanelRequestContext) => Promise<Requests[K]['output']>,
  ) => orca.panels.handle(name, (input, context) => handler(input as Requests[K]['input'], context));

  const sessions = new Sessions();
  const autoFetch = new AutoFetch(sessions);
  endSessions = () => {
    autoFetch.dispose();
    sessions.dispose();
    servers.dispose();
    wsl.dispose();
  };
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
  setRepoHostSource(currentHost);
  setHostActions(orcaHostActions(orca, workspaces));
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
  /** Whatever finds a workspace can fail to ask Orca's CLI. */
  const located = <T>(search: Promise<T>): Promise<T> => search.catch((err: unknown) => {
    throw err instanceof OrcaCliError ? new Error(`${text('workspaceNotFound', host.language)} ${err.message}`) : err;
  });
  const onPlace = onPlaceOf({ servers, wsl }, () => host.language);
  const tabs = new GraphTabs({ orca, sessions, workspaces, onPlace, fail });
  MainPanel.setPanelHost(tabs);

  const useLanguage = (next: string) => {
    if (next === host.language) return;
    setLanguage(next);
    runInBackground(storage.set(LANGUAGE_KEY, next), 'saving the language');
  };
  const notifyTo = (session: string, tab: string): PanelScope['notify'] => (level, message) => {
    if (sessions.get(session)) post('gg.notify', { session, level, message }, tab);
  };
  let storageProblemShown = isReadable;
  /** In the tab or panel that opens first. */
  const showStorageProblem = (session: string, tab: string) => {
    if (storageProblemShown) return;
    storageProblemShown = true;
    notifyTo(session, tab)('warning', text('storageUnreadable', host.language));
  };

  /** By tab or panel: the session being opened last. */
  const opening = new Map<string, string>();
  /** Ends an open that a later one of the same tab or panel overtook. */
  const assertOpenedLast = (panel: string, id: string) => {
    if (opening.get(panel) !== id) throw sessionOver();
    opening.delete(panel);
  };

  handle('gg.open', async (request, { panel }) => {
    useLanguage(request.language);
    opening.set(panel.id, request.session);
    // The path comes from a file anyone could have committed: open only what
    // the user has open in Orca.
    const { host: on, resume } = request;
    const named = on === undefined ? placeOnThisComputer(request.folder, platform) : { host: on, folder: request.folder };
    const place = await located(workspaces.placeOfView(named));
    if (!place) throw fail('unknownRepository');
    const locate = (folder: string): Place => (on === undefined ? placeOnThisComputer(folder, platform) : { host: place.host, folder });
    return onPlace(place, () => openGraph({
      ...request, folder: place.folder, repo: locate(request.repo).folder, ...(resume && { resume: { ...resume, repo: locate(resume.repo).folder } }),
    }, panel.id, place));
  });

  /** Runs on the host of `place`. */
  const openGraph = async (request: OpenRequest, tab: string, place: Place): Promise<null> => {
    if (!await mayOpen(request.folder, request.repo)) throw fail('unknownRepository');
    if (isLocal(place) && !await isGitAvailable()) throw fail('gitNotFound');
    const { resume } = request;
    const wanted = tabs.takeWanted(place);
    // The dropdown leads to what is in the folder and in the repository.
    const leadsTo = async (path: string) => await mayOpen(request.folder, path) || mayOpen(request.repo, path);
    const other = wanted ?? resume?.repo;
    const repo = other && await leadsTo(other) ? other : request.repo;

    const { session: id } = request;
    assertOpenedLast(tab, id);
    sessions.ofTab(tab)?.dispose();
    const session = new GraphSession(id, tab, new WorkerChannel(id, queue), () => {
      runInBackground(tabs.openFolder(place), 'showing the graph tab');
    }, () => {
      queue.drop(id);
      sessions.remove(id);
    });
    sessions.add(session);
    const scope: PanelScope = {
      folder: request.folder,
      host: currentRepoHost(),
      themeKind: THEME_KIND[request.theme],
      themeChanged: new EventEmitter(),
      notify: notifyTo(id, tab),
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
    showStorageProblem(id, tab);
    return null;
  };

  const sidebars = () => sessions.all().filter(session => session instanceof SidebarSession);
  // Those of the repository of the graph tab it is called in.
  const sidebarsOf = (repo: string) =>
    sidebars().filter(sidebar => sidebar.repo && sidebar.scope?.host.id === currentRepoHost().id && samePath(sidebar.repo, repo));
  MainPanel.onSidebarRefresh = (data, repo) => { for (const sidebar of sidebarsOf(repo)) sidebar.showPanelData(data); };
  MainPanel.onRefsUnread = repo => { for (const sidebar of sidebarsOf(repo)) sidebar.refreshSoon(); };
  // Called in the graph tab that changed its repository.
  MainPanel.onRepoChange = repo => {
    const scope = currentScope();
    for (const sidebar of sidebars()) if (scope && sidebar.place && samePlace(sidebar.place, placeOfScope(scope))) sidebar.showRepo(repo);
  };

  type SidebarContent = { place: Place | null; repoHost: RepoHost | null; server?: ServerState } & ({ repo: string } | { repo: null; message?: string });

  /** What the sidebar shows for the workspace in view, or why it can't. */
  const sidebarContent = async (workspaceId: string | null): Promise<SidebarContent> => {
    const nothing = (key: StringKey) => ({ place: null, repoHost: null, repo: null, message: text(key, host.language) });
    let place: Place;
    try {
      const workspace = workspaceId === null ? null : await located(workspaces.byId(workspaceId));
      if (!workspace) return nothing('noWorkspace');
      if (!workspace.place) return nothing('machineUnknown');
      ({ place } = workspace);
    } catch (err) {
      return { place: null, repoHost: null, repo: null, message: errorMessageOf(err) };
    }
    const { folder } = place;
    if (isLocal(place) && !await isGitAvailable()) return nothing('gitNotFound');
    try {
      return await onPlace(place, async () => {
        const repoHost = currentRepoHost();
        const shown = sessions.all().find(({ graph, scope }) => graph && scope && samePlace(placeOfScope(scope), place))?.graph?.repoPath;
        const repo = shown ?? await findRepo(folder);
        const server = isOnServer(place) ? await servers.inUse(place.host) : undefined;
        if (repo) return { place, repoHost, repo, server };
        // It may be another server than the one Orca means.
        if (!isLocal(place) && !await repoHost.stat(folder)) throw new FolderNotOnServerError(folder);
        return { place, repoHost, repo, server, message: text('notARepository', host.language) };
      });
    } catch (err) {
      if (!(err instanceof ServerUnavailableError)) throw err;
      if (!isOnServer(place)) return { place, repoHost: null, repo: null, message: err.message };
      return { place, repoHost: null, repo: null, server: { ...await servers.choices(place.host), problem: err.problem } };
    }
  };

  handle('gg.sidebar.workspace', () => workspaces.inView());

  handle('gg.sidebar.open', async ({ session: id, workspaceId, language: next }, { panel }) => {
    useLanguage(next);
    opening.set(panel.id, id);
    const content = await sidebarContent(workspaceId);
    // The person has moved on to another workspace meanwhile.
    assertOpenedLast(panel.id, id);
    sessions.ofTab(panel.id)?.dispose();
    const session = new SidebarSession(id, panel.id, new WorkerChannel(id, queue), {
      root: ROOT, layouts, place: content.place, host: content.repoHost, server: content.server,
      notify: notifyTo(id, panel.id),
      readByGraph: repo => tabs.readsChangesOf(repo),
      itemGone: () => text('sidebarItemGone', host.language),
      endClosedTabs: () => sessions.endClosedTabs(),
      notRead: () => text('sidebarNotRead', host.language),
    }, () => {
      queue.drop(id);
      sessions.remove(id);
    });
    sessions.add(session);
    if (content.repo !== null) session.showRepo(content.repo);
    else session.showNoRepo({ server: content.server, message: content.message ?? (content.server ? undefined : '') });
    showStorageProblem(id, panel.id);
    return null;
  });

  const sidebarOf = (id: string): SidebarSession => {
    sessions.heard(id);
    const session = sessions.get(id);
    if (!(session instanceof SidebarSession)) throw sessionOver();
    return session;
  };
  handle('gg.sidebar.server', async ({ session, choice }) => {
    const { place } = sidebarOf(session);
    if (!place || !isOnServer(place)) throw sessionOver();
    try {
      if (choice === null) await servers.forget(place.host);
      else await servers.choose(place.host, choice, place.folder);
    } catch (err) {
      return serverProblem(err, place.host, choice ?? '', host.language);
    }
    // They use the connection that was closed. Each opens again by itself.
    for (const open of sessions.all()) if (open.graph && open.scope?.host.id === place.host) open.dispose();
    return null;
  });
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

  handle('gg.visible', async ({ session, visible }) => {
    sessions.get(session)?.visibility.set(visible);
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
    const id = await workspaces.inView();
    const workspace = id === null ? null : await located(workspaces.byId(id));
    if (!workspace) throw fail('noWorkspace');
    if (!workspace.place) throw fail('machineUnknown');
    await tabs.openWorkspace(workspace, workspace.place);
  });
}
