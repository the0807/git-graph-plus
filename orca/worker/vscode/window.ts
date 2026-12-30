import { EventEmitter, type Event } from './events';
import { getHost } from './host';
import { currentScope } from './scope';
import type { TreeDataProvider, TreeView } from './tree';
import { ColorThemeKind, type TextEditor, type WebviewPanel } from './types';

interface MessageOptions { modal?: boolean; detail?: string }

/** Shows the text in the graph tab, which answers one that has buttons. */
const show = (level: 'info' | 'warning' | 'error') => (
  message: string, ...items: Array<string | MessageOptions>
): Promise<string | undefined> => {
  const scope = currentScope();
  const buttons = items.filter(item => typeof item === 'string');
  const { modal = false, detail } = items.find(item => typeof item !== 'string') ?? {};
  if (scope && (buttons.length || modal)) {
    return scope.runTask({ kind: 'ask', level, message, detail, modal, buttons }).then(answer => answer ?? undefined);
  }
  if (scope) scope.notify(level, message);
  else getHost().log(message);
  return Promise.resolve(undefined);
};

/** Orca doesn't tell when its window gets the focus. */
const noWindowState = new EventEmitter<{ readonly focused: boolean }>();

/** Outside a tab there is no theme to change. */
const noTheme = new EventEmitter<unknown>();

export const window = {
  activeTextEditor: undefined as TextEditor | undefined,
  get activeColorTheme(): { kind: ColorThemeKind } { return { kind: currentScope()?.themeKind ?? ColorThemeKind.Dark }; },
  get onDidChangeActiveColorTheme(): Event<unknown> { return (currentScope()?.themeChanged ?? noTheme).event; },

  onDidChangeWindowState: noWindowState.event,

  showInformationMessage: show('info'),
  showWarningMessage: show('warning'),
  showErrorMessage: show('error'),

  createTreeView: <T>(id: string, { treeDataProvider }: { treeDataProvider: TreeDataProvider<T> }): TreeView<T> => {
    const trees = currentScope()?.trees;
    if (!trees) throw new Error('Tree views belong to the sidebar panel');
    return trees.createTreeView(id, treeDataProvider as TreeDataProvider<unknown>);
  },

  createWebviewPanel: (_viewType: string, _title: string, _column: unknown, _options?: unknown): WebviewPanel => {
    // Orca opens the tab, which main.ts hands to MainPanel.openPanel.
    throw new Error('Not used in Orca');
  },
};
