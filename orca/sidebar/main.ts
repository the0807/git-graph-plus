import { mount } from 'svelte';
import menus from 'virtual:sidebar-menus';
import '../../webview-ui/src/styles/icons.css';
import '../../webview-ui/src/styles/tokens.css';
import '../../webview-ui/src/styles/global.css';
import '../../webview-ui/src/styles/shared.css';
import '../../webview-ui/src/styles/motion.css';
import { surfaceFailure } from '../../webview-ui/src/lib/utils/surface';
import { showNotice } from '../frame/overlay';
import { applyTheme, isVisible, stylePage } from '../frame/page';
import { runTask, type TaskHost } from '../frame/tasks';
import type { PluginBridge } from '../frame/worker-session';
import { SidebarConnection, type WorkspaceContext } from './connection';
import { SidebarModel } from './model.svelte';
import Sidebar from './Sidebar.svelte';

/** The slice of Orca's frame API the panel uses. */
interface OrcaPanel extends TaskHost {
  readonly locale: string;
  readonly plugin: PluginBridge;
  on(event: 'theme', handler: () => void): unknown;
  /** Also tells the workspace in view when the panel starts to listen. */
  on(event: 'workspace.changed', handler: (change: { context: WorkspaceContext }) => void): unknown;
}

declare const orca: OrcaPanel;

const language = orca.locale;
stylePage(language);

const model = new SidebarModel();
const connection = new SidebarConnection(orca.plugin, language, {
  deliver: message => model.receive(message),
  onNotify: showNotice,
  onFailed: message => model.fail(message),
  onTask: (task, signal) => runTask(task, orca, language, signal),
  isVisible,
});
mount(Sidebar, {
  target: document.getElementById('app')!,
  props: {
    model, menus, language,
    actions: {
      toggle: (view, id, open) => connection.toggle(view, id, open),
      run: (command, view, id) => connection.run(command, view, id),
      click: (view, id) => connection.click(view, id),
      retry: () => connection.retry(),
      chooseServer: choice => connection.chooseServer(choice),
      copy: value => surfaceFailure(runTask({ kind: 'copy', text: value }, orca, language, new AbortController().signal)),
    },
  },
});

orca.on('theme', applyTheme);
orca.on('workspace.changed', ({ context }) => connection.show(context));
document.addEventListener('visibilitychange', () => {
  if (isVisible()) connection.shown();
  else connection.hidden();
});
