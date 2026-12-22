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
  Value<vscode.TreeItemCollapsibleState.None>, Value<vscode.TreeItemCollapsibleState.Collapsed>, Value<vscode.TreeItemCollapsibleState.Expanded>,
  Value<vscode.ConfigurationTarget.Global>, Value<vscode.ConfigurationTarget.Workspace>, Value<vscode.ConfigurationTarget.WorkspaceFolder>,
] = [
  `${compat.ViewColumn.Active}`, `${compat.ViewColumn.Beside}`, `${compat.ViewColumn.One}`,
  `${compat.ColorThemeKind.Light}`, `${compat.ColorThemeKind.Dark}`, `${compat.ColorThemeKind.HighContrast}`, `${compat.ColorThemeKind.HighContrastLight}`,
  `${compat.TreeItemCollapsibleState.None}`, `${compat.TreeItemCollapsibleState.Collapsed}`, `${compat.TreeItemCollapsibleState.Expanded}`,
  `${compat.ConfigurationTarget.Global}`, `${compat.ConfigurationTarget.Workspace}`, `${compat.ConfigurationTarget.WorkspaceFolder}`,
];

// Every name the compat module exports exists in vscode, apart from its own
// connections to Orca.
type Own = 'connectHost' | 'setLanguage';
type Unknown = Exclude<keyof typeof compat, keyof typeof vscode | Own>;
export const noUnknownExports: [Unknown] extends [never] ? true : false = true;

type UnknownIn<Real, Mine> = Exclude<keyof Mine, keyof Real>;
export const noUnknownMembers: [
  UnknownIn<typeof vscode.window, typeof compat.window> | UnknownIn<typeof vscode.workspace, typeof compat.workspace>
  | UnknownIn<typeof vscode.commands, typeof compat.commands> | UnknownIn<typeof vscode.env, typeof compat.env>
  | UnknownIn<typeof vscode.extensions, typeof compat.extensions> | UnknownIn<typeof vscode.l10n, typeof compat.l10n>
  | UnknownIn<vscode.WebviewPanel, compat.WebviewPanel> | UnknownIn<vscode.Webview, compat.Webview>
] extends [never] ? true : false = true;

/**
 * `Real` cut down to the members `Mine` offers, through arguments, results,
 * promises and arrays. Enums become numbers (compared above). Of an
 * overloaded function only the last form is compared, and nothing where
 * `Mine` is `unknown`.
 */
type Cut<Real, Mine> =
  0 extends 1 & Real ? Real
    : unknown extends Mine ? Mine
    : Real extends number ? number
      : Real extends string | boolean | symbol | null | undefined | void | Uint8Array ? Real
        : CutObject<Real, NonNullable<Mine>>;
type CutObject<Real, Mine> =
  // A primitive has no members to cut to: compare with all of `Real`.
  0 extends 1 & Mine ? Real
    : [Mine] extends [string | number | boolean] ? Real
    : [Mine] extends [(...args: infer MineArgs) => infer MineResult]
      ? Real extends (...args: infer RealArgs) => infer RealResult ? (...args: CutArgs<RealArgs, MineArgs>) => Cut<RealResult, MineResult> : Real
      : [Mine] extends [PromiseLike<infer MineValue>]
        ? Real extends PromiseLike<infer RealValue> ? PromiseLike<Cut<RealValue, MineValue>> : Real
        : [Mine] extends [ReadonlyArray<infer MineItem>]
          ? Real extends Array<infer RealItem> ? Array<Cut<RealItem, MineItem>>
            : Real extends ReadonlyArray<infer RealItem> ? ReadonlyArray<Cut<RealItem, MineItem>> : Real
          : { [K in keyof Real as K extends keyof Mine ? K : never]: K extends keyof Mine ? Cut<Real[K], Mine[K]> : never };
type CutArgs<Real extends unknown[], Mine extends unknown[]> = { [I in keyof Real]: I extends keyof Mine ? Cut<Real[I], Mine[I]> : Real[I] };

// The message functions' form with plain text buttons, not their last one.
type Messages = 'showInformationMessage' | 'showWarningMessage' | 'showErrorMessage';
type ShowMessage = (message: string, options: vscode.MessageOptions, ...items: string[]) => Thenable<string | undefined>;
export const realMessages: (real: typeof vscode.window) => Record<Messages, ShowMessage> = real => real;
type Window = Omit<typeof vscode.window, Messages | 'createTreeView'> & Record<Messages, ShowMessage>;
export const windowNamespace: Cut<Window, typeof compat.window> = compat.window;
// Cut can't see through createTreeView's own type parameter.
export const treeItem: Pick<vscode.TreeItem, 'label' | 'collapsibleState' | 'contextValue' | 'description' | 'tooltip' | 'command'> = new compat.TreeItem('', compat.TreeItemCollapsibleState.None);
export const treeView: Same<'visible' | 'reveal' | 'dispose', compat.TreeView<unknown>> = undefined as unknown as vscode.TreeView<unknown>;
// Three members take less than vscode's: a setting's scope can only be a Uri,
// a file watcher's pattern only a RelativePattern. The shared code passes
// nothing else, and its own type check fails if that changes. Here they are
// compared for what they do take (the change event above).
type Workspace = Omit<typeof vscode.workspace, 'getConfiguration' | 'onDidChangeConfiguration' | 'createFileSystemWatcher'> & {
  getConfiguration(section?: string): vscode.WorkspaceConfiguration;
  createFileSystemWatcher(pattern: compat.RelativePattern): vscode.FileSystemWatcher;
};
export const workspaceNamespace: Cut<Workspace, typeof compat.workspace> = compat.workspace;
export const commandsNamespace: Cut<typeof vscode.commands, typeof compat.commands> = compat.commands;
export const envNamespace: Cut<typeof vscode.env, typeof compat.env> = compat.env;
export const extensionsNamespace: Cut<typeof vscode.extensions, typeof compat.extensions> = compat.extensions;
