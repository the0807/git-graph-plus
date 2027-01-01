import { logWarning } from '../../src/utils/log';
import type { JsonValue, StorageApi } from './orca-api';

/** In place of Orca's storage, for as long as the worker runs. */
function memoryStorage(): StorageApi {
  const values = new Map<string, JsonValue>();
  return {
    get: async key => values.get(key) ?? null,
    set: async (key, value) => { values.set(key, value); },
    delete: async key => { values.delete(key); },
    keys: async () => [...values.keys()],
  };
}

/** Orca refuses every read and write of a store whose file is damaged (since
 *  stablyai/orca#100076). The plugin works without what it had saved, and the
 *  file stays as it is. */
export async function openStorage(storage: StorageApi): Promise<{ storage: StorageApi; isReadable: boolean }> {
  try {
    await storage.keys();
    return { storage, isReadable: true };
  } catch (err) {
    logWarning('reading what was saved failed', err);
    return { storage: memoryStorage(), isReadable: false };
  }
}
