import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { MainPanel } from '../../src/panels/MainPanel';
import { RepoDiscoveryService } from '../../src/services/repo-discovery';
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
import { ensureViewFile, LinkedViewFileError } from './view-file';
import { connectHost, setLanguage, setWorkspaceFolder, Uri, type CompatHost } from './vscode';

/** The plugin folder: the bundle is at its root. */
const ROOT = dirname(fileURLToPath(import.meta.url));

/** The language of the last graph tab, for a command run before one is open. */
const LANGUAGE_KEY = 'language';

const isLocal = (workspace: OrcaWorkspace) => workspace.hostId === null || workspace.hostId === 'local';

/** Whether the repo dropdown of `root`'s tab can lead to `repo`. */
async function isRepoUnder(root: string, repo: string): Promise<boolean> {
  if (samePath(root, repo)) return true;
  return (await RepoDiscoveryService.discoverRepos([root])).some(found => samePath(found.path, repo));
}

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
  const queue = new PostQueue(chunks => {
    if (session?.id !== chunks[0].session) return;
    post('gg.msg', { chunks }, session.tab);
    for (const chunk of chunks) {
      if (chunk.index === chunk.total - 1) session.posted = chunk.seq;
    }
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
    const { resume } = request;
    const repo = resume && await isRepoUnder(request.repo, resume.repo) ? resume.repo : request.repo;

    const previous = session;
    previous?.dispose();
    if (previous && previous.tab !== panel.id) post('gg.closed', { session: previous.id }, previous.tab);

    const next = new GraphSession(request.session, panel.id, new WorkerChannel(request.session, queue), () => {
      queue.drop(next.id);
      if (session === next) session = null;
    });
    session = next;
    setWorkspaceFolder(request.repo);
    // The filters MainPanel saves are the closed tab's, not this one's.
    MainPanel.forgetGraphState();
    MainPanel.createOrShow(Uri.file(ROOT), repo);
    if (resume) {
      if (repo !== resume.repo) {
        void next.panel.webview.postMessage({ type: 'repoChanged', payload: { what: 'repo' } });
      } else if (resume.getLog) {
        // Before the refresh: it sets the filters the refresh uses.
        next.deliver(resume.getLog);
      }
      runInBackground(MainPanel.currentPanel?.postRefresh(), 'refresh after a reconnect');
    }
    return null;
  });

  handle('gg.send', async chunk => {
    if (session?.id !== chunk.session || !session.receive(chunk)) throw sessionOver();
    return null;
  });

  handle('gg.ping', async request => {
    if (!session) return { status: 'unknown' };
    return session.id === request.session ? { status: 'alive', seq: session.posted } : { status: 'replaced' };
  });

  orca.commands.register('open', async () => {
    const [context, { workspaces }] = await Promise.all([
      orca.host.call('workspace.readContext'), orca.host.call('workspace.list'),
    ]);
    const workspace = workspaces.find(w => w.id === context?.workspaceId);
    if (!workspace) throw fail('noWorkspace');
    if (!isLocal(workspace)) throw fail(workspace.hostId?.startsWith('ssh:') ? 'sshNotSupportedYet' : 'notSupportedYet');
    const path = await ensureViewFile(workspace.path).catch((err: unknown) => {
      throw err instanceof LinkedViewFileError ? fail('viewFileIsLink') : err;
    });
    if (!path) throw fail('notARepository');
    await orca.host.call('editor.open', { workspaceId: workspace.id, path });
  });
}
