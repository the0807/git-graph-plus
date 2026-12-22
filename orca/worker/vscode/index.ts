// The `vscode` module of the Orca bundle: esbuild (and this folder's
// tsconfig) resolve `import * as vscode from 'vscode'` in the shared code to
// this file. It has only what that code uses; anything else fails
// `npm run typecheck:orca`. conformance.ts holds it to the real types.

import { writeFile } from 'fs/promises';
import { basename } from 'path';
import { text } from '../strings';
import { getConfiguration, onDidChangeConfiguration } from './config';
import { getHost } from './host';
import { currentScope } from './scope';
import type { Disposable } from './events';
import type { Extension, WorkspaceFolder } from './types';
import { Uri } from './uri';
import { createFileSystemWatcher } from './watcher';

export { ConfigurationTarget, type ConfigurationChangeEvent, type ConfigurationScope, type WorkspaceConfiguration } from './config';
export { Disposable, EventEmitter, type Event } from './events';
export { connectHost, type CompatHost } from './host';
export { l10n } from './l10n';
export * from './tree';
export * from './types';
export { Uri } from './uri';
export { RelativePattern, type FileSystemWatcher } from './watcher';
export { window } from './window';

export const workspace = {
  /** The folder of the graph tab whose code is running. */
  get workspaceFolders(): readonly WorkspaceFolder[] | undefined {
    const folder = currentScope()?.folder;
    return folder === undefined ? undefined : [{ uri: Uri.file(folder), name: basename(folder), index: 0 }];
  },
  getWorkspaceFolder: (_uri: Uri): WorkspaceFolder | undefined => undefined,
  getConfiguration,
  onDidChangeConfiguration,
  createFileSystemWatcher,
  fs: { writeFile: (uri: Uri, content: Uint8Array): Promise<void> => writeFile(uri.fsPath, content) },
};

export function setLanguage(language: string): void {
  getHost().language = language;
}

export const commands = {
  registerCommand(command: string, callback: (...args: never[]) => unknown): Disposable {
    const registered = currentScope()?.trees?.commands;
    registered?.set(command, callback);
    return { dispose: () => { registered?.delete(command); } };
  },

  async executeCommand(command: string, ...args: unknown[]): Promise<unknown> {
    if (command === 'setContext') {
      currentScope()?.trees?.setContext(String(args[0]), args[1]);
      return undefined;
    }
    if (command === 'workbench.view.scm') return getHost().openSourceControl();
    if (command === 'workbench.action.openSettings') {
      // Orca has no command that opens its settings.
      currentScope()?.notify('info', text('settingsLocation', getHost().language));
      return undefined;
    }
    throw new Error(`${command} is not a command in Orca`);
  },
};

export const env = {
  get language(): string { return getHost().language; },
  clipboard: {
    writeText: async (value: string): Promise<void> => {
      // Resolving would have the caller say it was copied.
      if (!await currentScope()?.runTask({ kind: 'copy', text: value })) throw new Error(text('notCopied', getHost().language));
    },
  },
  openExternal: async (target: Uri): Promise<boolean> => (
    await currentScope()?.runTask({ kind: 'openExternal', url: target.toString() }) != null
  ),
};

export const extensions = {
  all: [] as ReadonlyArray<Extension<unknown>>,
  getExtension: <T>(_id: string): Extension<T> | undefined => undefined,
};
