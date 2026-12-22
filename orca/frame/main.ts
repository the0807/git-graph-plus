import { parseViewFile, type Theme } from '../worker/protocol';
import { text } from '../worker/strings';
import { Connection, type PluginBridge } from './connection';
import { fileIconFiller, type FileIconPack } from './file-icons';
import { OVERLAY_CSS, showCover, showNotice } from './overlay';
import { runTask, type TaskHost } from './tasks';
import { themeCss } from './theme';

// The graph tab: gives the shared webview app the VS Code API it expects,
// backed by the plugin's worker, and then loads it.

/** The slice of Orca's frame API the tab uses. */
interface OrcaFrame extends TaskHost {
  readonly locale: string;
  readonly plugin: PluginBridge;
  readonly document: { get(): Promise<{ content: { text: string } }> };
  on(event: 'theme', handler: () => void): unknown;
}

declare const orca: OrcaFrame;

declare global {
  interface Window {
    acquireVsCodeApi(): { postMessage(message: { type: string }): void; getState(): unknown; setState(state: unknown): void };
  }
}

const theme = (): Theme => (document.documentElement.classList.contains('light') ? 'light' : 'dark');

function applyThemeKind(): void {
  const light = theme() === 'light';
  document.body.classList.toggle('vscode-light', light);
  document.body.classList.toggle('vscode-dark', !light);
}

const isVisible = () => document.visibilityState === 'visible';

/** Resolves once the tab is in view. Orca also starts the tabs of workspaces
 *  that are not shown; their graphs can load when they are. */
function whenVisible(): Promise<void> {
  if (isVisible()) return Promise.resolve();
  return new Promise(resolve => {
    document.addEventListener('visibilitychange', () => resolve(), { once: true });
  });
}

async function boot(): Promise<void> {
  const style = document.createElement('style');
  style.textContent = themeCss() + OVERLAY_CSS;
  // First, so the app's own rules win over it.
  document.head.prepend(style);
  applyThemeKind();

  const language = orca.locale;
  document.documentElement.lang = language;

  const deliver = (data: unknown) => window.dispatchEvent(new MessageEvent('message', { data }));
  // A module rather than JSON: the tab may load its own scripts, not fetch.
  const loadIcons = async () => ((await import(new URL('../icons/file-icons.js', location.href).href)) as { default: FileIconPack }).default;
  const withIcons = fileIconFiller(loadIcons, deliver);
  const connection = new Connection(orca.plugin, {
    deliver: message => {
      if (message.type === 'setFileIconTheme') withIcons(message);
      else deliver(message);
    },
    onNotify: showNotice,
    onTask: (task, signal) => runTask(task, orca, language, signal),
    isVisible,
    theme,
  });
  orca.on('theme', () => {
    applyThemeKind();
    connection.themeChanged();
  });
  document.addEventListener('visibilitychange', () => {
    if (isVisible()) connection.shown();
  });
  let state: unknown;
  window.acquireVsCodeApi = () => ({
    postMessage: message => connection.send(message),
    getState: () => state,
    setState: next => { state = next; },
  });

  const start = async (): Promise<void> => {
    try {
      const { content } = await orca.document.get();
      await connection.open(parseViewFile(content.text), language);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      showCover(`${text('connectionFailed', language)} ${reason}`, text('reopenHere', language), () => { void start(); });
      return;
    }
    // Only now: the app asks for data as soon as it runs.
    const app = document.createElement('script');
    app.type = 'module';
    app.src = '../web/main.js';
    document.body.append(app);
  };
  await whenVisible();
  await start();
}

void boot();
