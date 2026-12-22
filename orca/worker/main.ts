import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { MainPanel } from '../../src/panels/MainPanel';
import { runInBackground } from '../../src/utils/background';
import { initL10n } from '../../src/utils/l10n';
import { setLogSink } from '../../src/utils/log';
import { samePath } from '../../src/utils/path';
import { PostQueue, WorkerChannel } from './channel';
import type { OrcaWorkerApi, OrcaWorkspace, PanelRequestContext } from './orca-api';
import type { Events, Requests } from './protocol';
import { GraphSession } from './session';
import { loadMemento } from './state';
import { text, type StringKey } from './strings';
import { ensureViewFile } from './view-file';
import { connectHost, setLanguage, setWorkspaceFolder, Uri, type CompatHost } from './vscode';

/** The plugin folder: the bundle is at its root. */
const ROOT = dirname(fileURLToPath(import.meta.url));

/** The language of the last graph tab, for a command run before one is open. */
const LANGUAGE_KEY = 'language';

const isLocal = (workspace: OrcaWorkspace) => workspace.hostId === null || workspace.hostId === 'local';

/** Orca passes `code` on to the tab, which then reconnects. */
const sessionOver = () => Object.assign(new Error('The session is over'), { code: 'conflict' });

/** Orca starts the worker for the plugin's first command or graph tab. */
export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  setLogSink(message => orca.log(message));
  const [memento, language] = await Promise.all([loadMemento(orca.storage), orca.storage.get(LANGUAGE_KEY)]);

  const post = <K extends keyof Events>(event: K, payload: Events[K], panel: string) => orca.panels.post(event, payload, { panel });
  const handle = <K extends keyof Requests>(
    name: K, handler: (input: Requests[K]['input'], context: PanelRequestContext) => Promise<Requests[K]['output']>,
  ) => orca.panels.handle(name, (input, context) => handler(input as Requests[K]['input'], context));

  /** The open graph tab. MainPanel shows one at a time. */
  let session: GraphSession | null = null;
  const queue = new PostQueue(chunk => {
    if (session?.id === chunk.session) post('gg.msg', chunk, session.tab);
  });

  const host: CompatHost = {
    language: typeof language === 'string' ? language : 'en',
    root: ROOT,
    createPanel: () => {
      if (!session) throw new Error('No graph tab is open');
      return session.panel;
    },
    notify: (level, message) => {
      if (session) post('gg.notify', { session: session.id, level, message }, session.tab);
    },
    openSourceControl: async () => {
      // Despite the name it leaves a shown Source Control open.
      await orca.host.call('commands.run', { action: 'sidebar.sourceControl.toggle' });
    },
    log: message => orca.log(message),
  };
  connectHost(host);
  initL10n(ROOT);
  MainPanel.setGlobalState(memento);

  const fail = (key: StringKey) => new Error(text(key, host.language));

  handle('gg.open', async (request, { panel }) => {
    if (request.language !== host.language) {
      setLanguage(request.language);
      runInBackground(orca.storage.set(LANGUAGE_KEY, request.language), 'saving the language');
    }
    // The path comes from a file anyone could have committed: open only what
    // the user has open in Orca.
    const { workspaces } = await orca.host.call('workspace.list');
    if (!workspaces.some(w => isLocal(w) && samePath(w.path, request.repo))) throw fail('unknownRepository');

    const previous = session;
    previous?.dispose();
    if (previous && previous.tab !== panel.id) post('gg.closed', { session: previous.id }, previous.tab);

    const next = new GraphSession(request.session, panel.id, new WorkerChannel(request.session, queue), () => {
      queue.drop(next.id);
      if (session === next) session = null;
    });
    session = next;
    setWorkspaceFolder(request.repo);
    MainPanel.createOrShow(Uri.file(ROOT), request.repo);
    if (request.resume) {
      // The tab's last getLog first: it sets the filters the refresh uses.
      if (request.resume.getLog) next.deliver(request.resume.getLog);
      runInBackground(MainPanel.currentPanel?.postRefresh(), 'refresh after a reconnect');
    }
    return null;
  });

  handle('gg.send', async chunk => {
    if (session?.id !== chunk.session || !session.receive(chunk)) throw sessionOver();
    return null;
  });

  handle('gg.ping', async request => ({ alive: session?.id === request.session }));

  orca.commands.register('open', async () => {
    const [context, { workspaces }] = await Promise.all([
      orca.host.call('workspace.readContext'), orca.host.call('workspace.list'),
    ]);
    const workspace = workspaces.find(w => w.id === context?.workspaceId);
    if (!workspace) throw fail('noWorkspace');
    if (!isLocal(workspace)) throw fail(workspace.hostId?.startsWith('ssh:') ? 'sshNotSupportedYet' : 'notSupportedYet');
    const path = await ensureViewFile(workspace.path);
    if (!path) throw fail('notARepository');
    await orca.host.call('editor.open', { workspaceId: workspace.id, path });
  });
}
