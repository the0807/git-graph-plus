import { logWarning } from '../../src/utils/log';
import { SequenceGuard } from '../../src/utils/sequence-guard';
import type { JsonValue, SettingsApi } from './orca-api';
import { replaceSettings, setSettingWriter } from './vscode/config';

const PREFIX = 'gitGraphPlus.';

const isMap = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value);
const listOf = (item: (value: unknown) => boolean) => (value: unknown) => Array.isArray(value) && value.every(item);

/** The settings Orca has no type for, which hold JSON text. `title` as
 *  settings-manifest.mjs makes it. */
export const JSON_SETTINGS = {
  graphColors: { title: 'Graph Colors', valid: listOf(item => typeof item === 'string') },
  branchColors: { title: 'Branch Colors', valid: listOf(isMap) },
  commitMessageLinks: { title: 'Commit Message Links', valid: listOf(isMap) },
  repoLinkHosts: { title: 'Repo Link Hosts', valid: isMap },
};

export type JsonSetting = keyof typeof JSON_SETTINGS;

const isJsonSetting = (key: string): key is JsonSetting => Object.hasOwn(JSON_SETTINGS, key);

/** The value of a JSON setting, or undefined when it doesn't have the form. */
function parse(key: JsonSetting, value: string): unknown {
  try {
    const parsed: unknown = JSON.parse(value);
    return JSON_SETTINGS[key].valid(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Keeps the shared code's configuration at the values set in Orca, and saves
 * what the graph changes there.
 * @param onInvalid Called when a JSON setting gets a value that can't be used.
 * @returns The JSON settings that can't be used now; their defaults are.
 */
export async function connectSettings(settings: SettingsApi, onInvalid: (key: JsonSetting) => void): Promise<{ readonly invalid: ReadonlySet<JsonSetting> }> {
  const reads = new SequenceGuard();
  /** The unusable text by setting, so it is reported once. */
  let rejected = new Map<JsonSetting, string>();

  const load = async () => {
    const ticket = reads.issue();
    let stored: Record<string, JsonValue>;
    try {
      stored = await settings.get();
    } catch (err) {
      logWarning('reading the settings failed', err);
      return;
    }
    if (!reads.isCurrent(ticket)) return;
    const values = new Map<string, unknown>();
    const nowRejected = new Map<JsonSetting, string>();
    for (const [key, value] of Object.entries(stored)) {
      if (!isJsonSetting(key)) {
        values.set(PREFIX + key, value);
      } else if (typeof value === 'string' && value.trim()) {
        const parsed = parse(key, value);
        if (parsed === undefined) nowRejected.set(key, value);
        else values.set(PREFIX + key, parsed);
      }
    }
    const before = rejected;
    rejected = nowRejected;
    replaceSettings(values);
    for (const [key, value] of rejected) {
      if (before.get(key) !== value) onInvalid(key);
    }
  };

  setSettingWriter(async (name, value) => {
    const key = name.slice(PREFIX.length);
    await settings.set(key, (isJsonSetting(key) ? JSON.stringify(value) : value) as JsonValue);
  });
  settings.onDidChange(load);
  await load();
  return { get invalid() { return new Set(rejected.keys()); } };
}
