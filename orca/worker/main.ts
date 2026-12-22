import { homedir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { MainPanel } from '../../src/panels/MainPanel';
import { runInBackground } from '../../src/utils/background';
import { initL10n } from '../../src/utils/l10n';
import { setLogSink } from '../../src/utils/log';
import { samePath } from '../../src/utils/path';
import { userCacheDir } from './cache-dir';
import { PostQueue, WorkerChannel } from './channel';
import type { OrcaWorkerApi, OrcaWorkspace, PanelRequestContext } from './orca-api';
import type { Events, Requests } from './protocol';
import { GraphSession } from './session';
import { Sessions } from './sessions';
import { connectSettings, JSON_SETTINGS, type JsonSetting, type SettingProblem } from './settings';
import { loadMemento } from './state';
import { text, type StringKey } from './strings';
import { ensureViewFile, LinkedViewFileError } from './view-file';
import { ColorThemeKind, connectHost, EventEmitter, setLanguage, Uri, type CompatHost } from './vscode';
import { runInScope, type PanelScope } from './vscode/scope';
import { findRepo, mayOpen } from './workspace-repo';

/** The plugin folder: the bundle is at its root. */
const ROOT = dirname(fileURLToPath(import.meta.url));

/** The language of the last graph tab, for a command run before one is open. */
const LANGUAGE_KEY = 'language';

const THEME_KIND = { light: ColorThemeKind.Light, dark: ColorThemeKind.Dark };

const isLocal = (workspace: OrcaWorkspace) => workspace.hostId === null || workspace.hostId === 'local';

/** Orca passes `code` on to the tab, which then reconnects. */
const sessionOver = () => Object.assign(new Error('The session is over'), { code: 'conflict' });

let endSessions = () => {};

/** Orca calls it before it stops the worker. */
export function deactivate(): void {
  endSessions();
}

/** Orca starts the worker for the plugin's first command or graph tab. */
export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  setLogSink(message => orca.log(message));
  const [memento, language] = await Promise.all([loadMemento(orca.storage), orca.storage.get(LANGUAGE_KEY)]);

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
  initL10n(ROOT);
  MainPanel.setGlobalState(memento);
  MainPanel.setAvatarCacheDir(join(userCacheDir(process.platform, process.env, homedir()), 'avatars'));
  const notifyInvalid = (key: JsonSetting, problem: SettingProblem, session: GraphSession) => post('gg.notify', {
    session: session.id, level: 'warning', message: problem === null
      ? text('invalidSetting', host.language, JSON_SETTINGS[key].title)
      : text('invalidSettingEntry', host.language, JSON_SETTINGS[key].title, problem),
  }, session.tab);
  const settings = await connectSettings(orca.settings, (key, problem) => {
    for (const session of sessions.all()) notifyInvalid(key, problem, session);
  });

  const fail = (key: StringKey) => new Error(text(key, host.language));

  handle('gg.open', async (request, { panel }) => {
    if (request.language !== host.language) {
      setLanguage(request.language);
      runInBackground(orca.storage.set(LANGUAGE_KEY, request.language), 'saving the language');
    }
    // The path comes from a file anyone could have committed: open only what
    // the user has open in Orca.
    const { workspaces } = await orca.host.call('workspace.list');
    if (!workspaces.some(w => isLocal(w) && samePath(w.path, request.folder))) throw fail('unknownRepository');
    if (!await mayOpen(request.folder, request.repo)) throw fail('unknownRepository');
    const { resume } = request;
    // The dropdown leads to what is in the folder and in the repository.
    const canResume = resume && (await mayOpen(request.folder, resume.repo) || await mayOpen(request.repo, resume.repo));
    const repo = canResume ? resume.repo : request.repo;

    sessions.ofTab(panel.id)?.dispose();
    const { session: id } = request;
    const session = new GraphSession(id, panel.id, new WorkerChannel(id, queue), () => {
      queue.drop(id);
      sessions.remove(id);
    });
    sessions.add(session);
    const scope: PanelScope = {
      folder: request.folder,
      themeKind: THEME_KIND[request.theme],
      themeChanged: new EventEmitter(),
      notify: (level, message) => { if (sessions.get(id)) post('gg.notify', { session: id, level, message }, panel.id); },
    };
    session.scope = scope;
    runInScope(scope, () => {
      const graph = MainPanel.openPanel(session.panel, Uri.file(ROOT), repo);
      if (!resume) return;
      if (repo !== resume.repo) {
        graph.post({ type: 'repoChanged', payload: { what: 'repo' } });
      } else if (resume.getLog) {
        // Before the refresh: it sets the filters the refresh uses.
        void session.deliver(resume.getLog);
      }
      runInBackground(graph.postRefresh(), 'refresh after a reconnect');
    });
    if (!resume) {
      for (const [key, problem] of settings.invalid) notifyInvalid(key, problem, session);
    }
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

  orca.commands.register('open', async () => {
    const [context, { workspaces }] = await Promise.all([
      orca.host.call('workspace.readContext'), orca.host.call('workspace.list'),
    ]);
    const workspace = workspaces.find(w => w.id === context?.workspaceId);
    if (!workspace) throw fail('noWorkspace');
    if (!isLocal(workspace)) throw fail(workspace.hostId?.startsWith('ssh:') ? 'sshNotSupportedYet' : 'notSupportedYet');
    const repo = await findRepo(workspace.path);
    if (!repo) throw fail('notARepository');
    const path = await ensureViewFile(workspace.path, repo).catch((err: unknown) => {
      throw err instanceof LinkedViewFileError ? fail('viewFileIsLink') : err;
    });
    await orca.host.call('editor.open', { workspaceId: workspace.id, path });
  });
}
