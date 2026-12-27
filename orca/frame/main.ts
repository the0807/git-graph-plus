import { parseViewFile } from '../worker/protocol';
import { text } from '../worker/strings';
import { Connection } from './connection';
import { followEditorFont, type EditorFont, type EditorFontSource } from './editor-font';
import { fileIconFiller, type FileIconPack } from './file-icons';
import { showCover, showNotice } from './overlay';
import { applyTheme, isVisible, stylePage, theme } from './page';
import { runTask, type TaskHost } from './tasks';
import type { PluginBridge } from './worker-session';

// The graph tab: gives the shared webview app the VS Code API it expects,
// backed by the plugin's worker, and then loads it.

/** The slice of Orca's frame API the tab uses. */
interface OrcaFrame extends TaskHost, EditorFontSource {
  readonly locale: string;
  readonly plugin: PluginBridge;
  readonly document: {
    get(): Promise<{ content: { text: string } }>;
    /** Since Orca 1.4.324: kept for the tab while Orca runs, up to 16,384 characters of JSON. */
    getViewState?(): unknown;
    setViewState?(state: unknown): void;
  };
  on(event: 'theme', handler: () => void): unknown;
  on(event: 'editor.typography.changed', handler: (font: EditorFont) => void): unknown;
}

declare const orca: OrcaFrame;

declare global {
  interface Window {
    acquireVsCodeApi(): { postMessage(message: { type: string }): void; getState(): unknown; setState(state: unknown): void };
  }
}

/** Resolves once the tab is in view. Orca also starts the tabs of workspaces
 *  that are not shown; their graphs can load when they are. */
function whenVisible(): Promise<void> {
  if (isVisible()) return Promise.resolve();
  return new Promise(resolve => {
    document.addEventListener('visibilitychange', () => resolve(), { once: true });
  });
}

async function boot(): Promise<void> {
  const language = orca.locale;
  stylePage(language);
  void followEditorFont(orca);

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
    applyTheme();
    connection.themeChanged();
  });
  document.addEventListener('visibilitychange', () => {
    if (isVisible()) connection.shown();
    else connection.hidden();
  });
  let state: unknown;
  window.acquireVsCodeApi = () => ({
    postMessage: message => connection.send(message),
    getState: () => state,
    setState: next => {
      state = next;
      // Orca unloads the tab when another one is shown.
      try {
        // Without what is undefined, which it doesn't take.
        orca.document.setViewState?.(JSON.parse(JSON.stringify(next)));
      } catch (err) {
        // Too long: the tab then goes back to what was kept before.
        console.warn('Git Graph+: the view was not kept', err);
      }
    },
  });

  const start = async (): Promise<void> => {
    try {
      const { content } = await orca.document.get();
      // There once the document is.
      state = orca.document.getViewState?.() ?? undefined;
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
