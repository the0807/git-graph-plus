import type { Event } from './events';
import type { Uri } from './uri';

export enum ViewColumn { Active = -1, Beside = -2, One = 1 }
export enum ColorThemeKind { Light = 1, Dark = 2, HighContrast = 3, HighContrastLight = 4 }

export interface WebviewOptions {
  readonly enableScripts?: boolean;
  readonly localResourceRoots?: readonly Uri[];
}

export interface Webview {
  html: string;
  options: WebviewOptions;
  readonly cspSource: string;
  // `any`, as in vscode's own types: the listener declares what it takes.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly onDidReceiveMessage: Event<any>;
  asWebviewUri(localResource: Uri): Uri;
  postMessage(message: unknown): PromiseLike<boolean>;
}

export interface WebviewPanel {
  readonly webview: Webview;
  readonly viewColumn: ViewColumn | undefined;
  readonly visible: boolean;
  iconPath?: Uri | { readonly light: Uri; readonly dark: Uri };
  readonly onDidDispose: Event<void>;
  readonly onDidChangeViewState: Event<unknown>;
  reveal(viewColumn?: ViewColumn, preserveFocus?: boolean): void;
  dispose(): void;
}

export interface Memento {
  keys(): readonly string[];
  get<T>(key: string): T | undefined;
  get<T>(key: string, defaultValue: T): T;
  update(key: string, value: unknown): PromiseLike<void>;
}

export interface TerminalOptions { name?: string; cwd?: string | Uri }

export interface Terminal {
  readonly name: string;
  readonly creationOptions: Readonly<TerminalOptions>;
  readonly exitStatus: { readonly code: number | undefined } | undefined;
  show(preserveFocus?: boolean): void;
  sendText(text: string, shouldExecute?: boolean): void;
  dispose(): void;
}

export interface TextEditor { readonly document: { readonly uri: Uri } }
export interface WorkspaceFolder { readonly uri: Uri; readonly name: string; readonly index: number }

export interface Extension<T> {
  readonly id: string;
  readonly extensionPath: string;
  readonly isActive: boolean;
  // `any`, as in vscode's own types.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly packageJSON: any;
  readonly exports: T;
  activate(): PromiseLike<T>;
}
