import { EventEmitter, type Event } from './events';
import { getHost, notSupported } from './host';
import { currentScope } from './scope';
import { ColorThemeKind, type Terminal, type TerminalOptions, type TextEditor, type WebviewPanel } from './types';
import type { Uri } from './uri';

interface MessageOptions { modal?: boolean; detail?: string }

/** Shows the text in the graph tab. Buttons are not offered yet, so a message
 *  that has them answers as when the user closes it. */
const show = (level: 'info' | 'warning' | 'error') => (
  message: string, ..._items: Array<string | MessageOptions>
): Promise<string | undefined> => {
  const scope = currentScope();
  if (scope) scope.notify(level, message);
  else getHost().log(message);
  return Promise.resolve(undefined);
};

/** Outside a tab there is no theme to change. */
const noTheme = new EventEmitter<unknown>();

export const window = {
  activeTextEditor: undefined as TextEditor | undefined,
  get activeColorTheme(): { kind: ColorThemeKind } { return { kind: currentScope()?.themeKind ?? ColorThemeKind.Dark }; },
  get onDidChangeActiveColorTheme(): Event<unknown> { return (currentScope()?.themeChanged ?? noTheme).event; },
  terminals: [] as readonly Terminal[],

  showInformationMessage: show('info'),
  showWarningMessage: show('warning'),
  showErrorMessage: show('error'),

  createWebviewPanel: (_viewType: string, _title: string, _column: unknown, _options?: unknown): WebviewPanel => {
    // Orca opens the tab, which main.ts hands to MainPanel.openPanel.
    throw notSupported();
  },

  showSaveDialog: async (_options?: { defaultUri?: Uri; filters?: Record<string, string[]>; title?: string }): Promise<Uri | undefined> => { throw notSupported(); },
  showOpenDialog: async (_options?: object): Promise<Uri[] | undefined> => { throw notSupported(); },
  showTextDocument: async (_uri: Uri): Promise<TextEditor> => { throw notSupported(); },
  createTerminal: (_options: TerminalOptions): Terminal => { throw notSupported(); },
};
