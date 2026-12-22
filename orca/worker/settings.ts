import { compileBranchColorRules } from '../../src/git/branch-color-resolver';
import { compileForgeHosts, resolveCommitLinkRules } from '../../src/git/commit-link-rules';
import { HEX_COLOR } from '../../src/git/graph-colors';
import { logWarning } from '../../src/utils/log';
import { SequenceGuard } from '../../src/utils/sequence-guard';
import type { JsonValue, SettingsApi } from './orca-api';
import { replaceSettings, setSettingWriter } from './vscode/config';

const PREFIX = 'gitGraphPlus.';

const isMap = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value);
const listOf = (item: (value: unknown) => boolean) => (value: unknown) => Array.isArray(value) && value.every(item);

interface JsonSettingForm {
  /** As settings-manifest.mjs makes it. */
  title: string;
  valid: (value: unknown) => boolean;
  /** Whether the shared code uses an entry; it skips the others silently,
   *  which VS Code's settings editor points out and Orca's can't. */
  usable: (entry: unknown, key: string) => boolean;
}

/** The settings Orca has no type for, which hold JSON text. */
export const JSON_SETTINGS = {
  graphColors: { title: 'Graph Colors', valid: listOf(item => typeof item === 'string'), usable: color => HEX_COLOR.test(String(color)) },
  branchColors: { title: 'Branch Colors', valid: listOf(isMap), usable: rule => compileBranchColorRules([rule]).length > 0 },
  commitMessageLinks: { title: 'Commit Message Links', valid: listOf(isMap), usable: rule => resolveCommitLinkRules([rule], false, null).length > 0 },
  repoLinkHosts: { title: 'Repo Link Hosts', valid: isMap, usable: (forge, host) => compileForgeHosts({ [host]: forge }).size > 0 },
} satisfies Record<string, JsonSettingForm>;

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

const MAX_SHOWN = 100;

/** The first entry of a JSON setting that has no effect, as text to show. */
function unusableEntry(key: JsonSetting, value: unknown): string | null {
  const form: JsonSettingForm = JSON_SETTINGS[key];
  const found = Object.entries(value as object).find(([name, entry]) => !form.usable(entry, name));
  if (!found) return null;
  const entry = JSON.stringify(found[1]);
  const shown = Array.isArray(value) ? entry : `${JSON.stringify(found[0])}: ${entry}`;
  return shown.length > MAX_SHOWN ? `${shown.slice(0, MAX_SHOWN)}…` : shown;
}

/** What is wrong with a JSON setting: an entry that is skipped, or null when
 *  none of it can be used. */
export type SettingProblem = string | null;

/**
 * Keeps the shared code's configuration at the values set in Orca, and saves
 * what the graph changes there.
 * @param onInvalid Called when a JSON setting gets a value with a problem.
 * @returns The JSON settings that have a problem now.
 */
export async function connectSettings(settings: SettingsApi, onInvalid: (key: JsonSetting, problem: SettingProblem) => void): Promise<{ readonly invalid: ReadonlyMap<JsonSetting, SettingProblem> }> {
  const reads = new SequenceGuard();
  /** The setting's text goes with its problem, so each text is reported once. */
  type Problems = Map<JsonSetting, { text: string; problem: SettingProblem }>;
  let problems: Problems = new Map();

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
    const found: Problems = new Map();
    for (const [key, value] of Object.entries(stored)) {
      if (!isJsonSetting(key)) {
        values.set(PREFIX + key, value);
      } else if (typeof value === 'string' && value.trim()) {
        const parsed = parse(key, value);
        if (parsed !== undefined) values.set(PREFIX + key, parsed);
        const problem = parsed === undefined ? null : unusableEntry(key, parsed);
        if (parsed === undefined || problem !== null) found.set(key, { text: value, problem });
      }
    }
    const before = problems;
    problems = found;
    replaceSettings(values);
    for (const [key, { text, problem }] of found) {
      if (before.get(key)?.text !== text) onInvalid(key, problem);
    }
  };

  setSettingWriter(async (name, value) => {
    const key = name.slice(PREFIX.length);
    await settings.set(key, (isJsonSetting(key) ? JSON.stringify(value) : value) as JsonValue);
  });
  settings.onDidChange(load);
  await load();
  return { get invalid() { return new Map([...problems].map(([key, { problem }]) => [key, problem])); } };
}
