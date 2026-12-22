import packageJson from '../../../package.json';
import { EventEmitter } from './events';
import type { Uri } from './uri';

export enum ConfigurationTarget { Global = 1, Workspace = 2, WorkspaceFolder = 3 }

export type ConfigurationScope = Uri;

export interface ConfigurationChangeEvent {
  affectsConfiguration(section: string, scope?: ConfigurationScope): boolean;
}

export interface WorkspaceConfiguration {
  get<T>(section: string): T | undefined;
  get<T>(section: string, defaultValue: T): T;
  inspect<T>(section: string): {
    key: string; defaultValue?: T; globalValue?: T; workspaceValue?: T; workspaceFolderValue?: T;
  } | undefined;
  update(section: string, value: unknown, target?: ConfigurationTarget | boolean | null): Promise<void>;
}

const defaults = new Map<string, unknown>(
  [packageJson.contributes.configuration].flat()
    .flatMap(group => Object.entries(group.properties))
    .map(([key, schema]): [string, unknown] => [key, schema.default]),
);

/** Values set while the worker runs. Orca's settings are not connected yet. */
const values = new Map<string, unknown>();

const changed = new EventEmitter<ConfigurationChangeEvent>();
export const onDidChangeConfiguration = changed.event;

/** The extension's own settings with their package.json defaults; VS Code's
 *  (`workbench`, `editor`, ...) don't exist here and read as not set. */
export function getConfiguration(section?: string, _scope?: ConfigurationScope | null): WorkspaceConfiguration {
  const full = (key: string) => (section ? `${section}.${key}` : key);
  return {
    get<T>(key: string, defaultValue?: T) {
      const value = values.get(full(key)) ?? defaults.get(full(key));
      return (value === undefined ? defaultValue : value) as T;
    },
    inspect<T>(key: string) {
      const name = full(key);
      return { key: name, defaultValue: defaults.get(name) as T | undefined, globalValue: values.get(name) as T | undefined };
    },
    async update(key, value) {
      const name = full(key);
      if (value === undefined) values.delete(name);
      else values.set(name, value);
      changed.fire({ affectsConfiguration: s => name === s || name.startsWith(`${s}.`) });
    },
  };
}
