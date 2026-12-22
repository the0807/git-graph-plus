import type { JsonValue, StorageApi } from './orca-api';
import type { Memento } from './vscode/types';

const PREFIX = 'state.';

/** The extension's globalState on Orca's storage. A Memento reads
 *  synchronously, so everything is loaded first. */
export async function loadMemento(storage: StorageApi): Promise<Memento> {
  const values = new Map<string, unknown>();
  const stored = (await storage.keys()).filter(key => key.startsWith(PREFIX));
  await Promise.all(stored.map(async key => { values.set(key.slice(PREFIX.length), await storage.get(key)); }));
  return {
    keys: () => [...values.keys()],
    get: <T>(key: string, defaultValue?: T) => (values.has(key) ? values.get(key) : defaultValue) as T,
    async update(key, value) {
      if (value === undefined) {
        values.delete(key);
        await storage.delete(PREFIX + key);
      } else {
        values.set(key, value);
        await storage.set(PREFIX + key, value as JsonValue);
      }
    },
  };
}
