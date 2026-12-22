import { EventEmitter } from './events';
import { getHost, notSupported } from './host';
import { ColorThemeKind, type Terminal, type TerminalOptions, type TextEditor, type WebviewPanel } from './types';
import type { Uri } from './uri';

interface MessageOptions { modal?: boolean; detail?: string }

/** Shows the text in the graph tab. Buttons are not offered yet, so a message
 *  that has them answers as when the user closes it. */
const show = (level: 'info' | 'warning' | 'error') => (
  message: string, ..._items: Array<string | MessageOptions>
): Promise<string | undefined> => {
  getHost().notify(level, message);
  return Promise.resolve(undefined);
};

const themeChanged = new EventEmitter<unknown>();

export const window = {
  activeTextEditor: undefined as TextEditor | undefined,
  activeColorTheme: { kind: ColorThemeKind.Dark },
  onDidChangeActiveColorTheme: themeChanged.event,
  terminals: [] as readonly Terminal[],

  showInformationMessage: show('info'),
  showWarningMessage: show('warning'),
  showErrorMessage: show('error'),

  createWebviewPanel: (_viewType: string, _title: string, _column: unknown, _options?: unknown): WebviewPanel => getHost().createPanel(),

  showSaveDialog: async (_options?: { defaultUri?: Uri; filters?: Record<string, string[]>; title?: string }): Promise<Uri | undefined> => { throw notSupported(); },
  showOpenDialog: async (_options?: object): Promise<Uri[] | undefined> => { throw notSupported(); },
  showTextDocument: async (_uri: Uri): Promise<TextEditor> => { throw notSupported(); },
  createTerminal: (_options: TerminalOptions): Terminal => { throw notSupported(); },
};
