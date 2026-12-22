// Type check only (tsconfig.conformance.json): what ./index.ts offers must be
// usable wherever the real `vscode` is, so the shared code behaves the same
// under both. Values go compat -> vscode. Interfaces the shared code receives
// go vscode -> compat: they may leave members out, not change them.
//
// Enums are declared twice, which TypeScript never lets match. Members that
// hold one are left out here and their numbers compared instead.

import type * as vscode from 'vscode';
import * as compat from './index';

export const env: Pick<typeof vscode.env, 'language'> = compat.env;
export const l10nT: (message: string, ...args: Array<string | number | boolean>) => string = compat.l10n.t;

declare const realPanel: vscode.WebviewPanel;
declare const realMemento: vscode.Memento;
declare const realTerminal: vscode.Terminal;
declare const realUri: vscode.Uri;
declare const realWatcher: vscode.FileSystemWatcher;
declare const realConfigEvent: vscode.ConfigurationChangeEvent;

type Same<K extends PropertyKey, T> = Pick<T, Extract<K, keyof T>>;

export const memento: compat.Memento = realMemento;
export const uriParts: Same<'scheme' | 'authority' | 'path' | 'query' | 'fragment' | 'fsPath', compat.Uri> = realUri;
export const uriBack: Pick<vscode.Uri, 'scheme' | 'authority' | 'path' | 'query' | 'fragment' | 'fsPath'> = compat.Uri.file('/');
export const panel: Pick<compat.WebviewPanel, 'visible'> & { webview: Pick<compat.Webview, 'html' | 'cspSource' | 'postMessage'> } = realPanel;
export const terminal: Pick<compat.Terminal, 'name' | 'show' | 'sendText' | 'dispose'> = realTerminal;
export const watcher: Pick<compat.FileSystemWatcher, 'dispose'> = realWatcher;
export const configEvent: (section: string) => boolean = section => realConfigEvent.affectsConfiguration(section);

// `${enum}` spells a member's value, so these fail when a number differs.
type Value<E extends number> = `${E}`;
export const enums: [
  Value<vscode.ViewColumn.Active>, Value<vscode.ViewColumn.Beside>, Value<vscode.ViewColumn.One>,
  Value<vscode.ColorThemeKind.Light>, Value<vscode.ColorThemeKind.Dark>, Value<vscode.ColorThemeKind.HighContrast>, Value<vscode.ColorThemeKind.HighContrastLight>,
  Value<vscode.ConfigurationTarget.Global>, Value<vscode.ConfigurationTarget.Workspace>, Value<vscode.ConfigurationTarget.WorkspaceFolder>,
] = [
  `${compat.ViewColumn.Active}`, `${compat.ViewColumn.Beside}`, `${compat.ViewColumn.One}`,
  `${compat.ColorThemeKind.Light}`, `${compat.ColorThemeKind.Dark}`, `${compat.ColorThemeKind.HighContrast}`, `${compat.ColorThemeKind.HighContrastLight}`,
  `${compat.ConfigurationTarget.Global}`, `${compat.ConfigurationTarget.Workspace}`, `${compat.ConfigurationTarget.WorkspaceFolder}`,
];

// Every name the compat module exports exists in vscode, apart from its own
// connections to Orca.
type Own = 'connectHost' | 'setWorkspaceFolder' | 'setLanguage';
type Unknown = Exclude<keyof typeof compat, keyof typeof vscode | Own>;
export const noUnknownExports: [Unknown] extends [never] ? true : false = true;

type UnknownIn<Real, Mine> = Exclude<keyof Mine, keyof Real>;
export const noUnknownMembers: [
  UnknownIn<typeof vscode.window, typeof compat.window> | UnknownIn<typeof vscode.workspace, typeof compat.workspace>
  | UnknownIn<typeof vscode.commands, typeof compat.commands> | UnknownIn<typeof vscode.env, typeof compat.env>
  | UnknownIn<typeof vscode.extensions, typeof compat.extensions> | UnknownIn<typeof vscode.l10n, typeof compat.l10n>
  | UnknownIn<vscode.WebviewPanel, compat.WebviewPanel> | UnknownIn<vscode.Webview, compat.Webview>
] extends [never] ? true : false = true;
