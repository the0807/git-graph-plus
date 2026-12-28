import packageJson from '../../../package.json';
import ownSettings from '../../own-settings.json';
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

const defaults = new Map<string, unknown>([
  ...[packageJson.contributes.configuration].flat()
    .flatMap(group => Object.entries(group.properties))
    .map(([key, schema]): [string, unknown] => [key, schema.default]),
  ...ownSettings.map((setting): [string, unknown] => [`gitGraphPlus.${setting.key}`, setting.default]),
]);

/** The values set in Orca (../settings.ts), by full name. */
let values: ReadonlyMap<string, unknown> = new Map();
let write: (name: string, value: unknown) => Promise<void> = async () => {};

/** Where `update` saves a value. */
export function setSettingWriter(writer: typeof write): void {
  write = writer;
}

const changed = new EventEmitter<ConfigurationChangeEvent>();
export const onDidChangeConfiguration = changed.event;

const valueOf = (name: string): unknown => values.get(name) ?? defaults.get(name);

/** Take over the values set in Orca, and tell of the ones that changed. */
export function replaceSettings(next: ReadonlyMap<string, unknown>): void {
  const names = new Set([...values.keys(), ...next.keys()]);
  const before = new Map([...names].map(name => [name, JSON.stringify(valueOf(name))]));
  values = next;
  const changes = [...names].filter(name => JSON.stringify(valueOf(name)) !== before.get(name));
  if (!changes.length) return;
  changed.fire({ affectsConfiguration: section => changes.some(name => name === section || name.startsWith(`${section}.`)) });
}

/** The extension's own settings with their package.json defaults; VS Code's
 *  (`workbench`, `editor`, ...) don't exist here and read as not set. */
export function getConfiguration(section?: string, _scope?: ConfigurationScope | null): WorkspaceConfiguration {
  const full = (key: string) => (section ? `${section}.${key}` : key);
  return {
    get<T>(key: string, defaultValue?: T) {
      const value = valueOf(full(key));
      return (value === undefined ? defaultValue : value) as T;
    },
    inspect<T>(key: string) {
      const name = full(key);
      return { key: name, defaultValue: defaults.get(name) as T | undefined, globalValue: values.get(name) as T | undefined };
    },
    async update(key, value) {
      const name = full(key);
      // Orca can't unset a setting.
      const next = value === undefined ? defaults.get(name) : value;
      await write(name, next);
      replaceSettings(new Map(values).set(name, next));
    },
  };
}
